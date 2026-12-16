"""Camadas 2.5D com luz para o Depth Parallax do /lab/vfx/ (preparação offline, fora do build).

Para cada foto:
  1. Recorte: SAM 2.1 escolhe o objeto a partir da caixa de direção de arte e o BiRefNet dá a
     borda fina (cabelo, alfa suave). O alfa final é o do BiRefNet dentro da máscara do SAM.
  2. Fundo: LaMa preenche o que o objeto esconde.
  3. Profundidade: Depth Anything V2 Small. O fundo fica plano por linha sob o objeto e o objeto
     vira um plano ajustado por mínimos quadrados (anda como corpo rígido, sem ondular).
  4. Luz: Marigold Normals dá as normais e o Marigold IID (lighting) separa o sombreamento
     original. O shader troca esse sombreamento por um novo, com a luz seguindo o ponteiro.

Saída em src/design-system/lab/media/depth/:
  <id>-bg.webp        fundo preenchido (RGB)
  <id>-fg.webp        objeto com alfa (RGBA), cores estendidas para fora da borda
  <id>-depth.webp     R = profundidade do fundo, G = do objeto (lossless)
  <id>-bg-light.webp  RG = normal x/y do fundo (completada sob o objeto), B = sombreamento
  <id>-fg-light.webp  RG = normal x/y do objeto, B = sombreamento (sem alfa: o navegador
                      pré-multiplica o alfa e perderia precisão nas normais)

Uso: python scripts/depth/depth_layers.py --models DIR [--only id]
DIR precisa ter (todos com licença que permite uso comercial):
  depth_small.onnx            onnx-community/depth-anything-v2-small (Apache 2.0)
  sam2/vision_encoder.onnx    onnx-community/sam2.1-hiera-large-ONNX (Apache 2.0),
  sam2/prompt_encoder_mask_decoder.onnx  com os .onnx_data ao lado
  birefnet/model.onnx         onnx-community/BiRefNet-ONNX (MIT)
  birefnet-portrait/model.onnx  onnx-community/BiRefNet-portrait-ONNX (MIT)
  lama.onnx                   Carve/LaMa-ONNX, lama_fp32.onnx (Apache 2.0)
O Marigold (prs-eth/marigold-normals-v1-1 e marigold-iid-lighting-v1-1, OpenRAIL++) vem do
Hugging Face pelo diffusers. Dependências: onnxruntime, numpy, opencv-python-headless, pillow,
torch e diffusers (HF_HUB_DISABLE_XET=1 se o proxy bloquear o Xet). A saída é versionada; o site
não precisa do Python.
"""
import argparse
import os

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MEDIA = os.path.join(ROOT, 'src', 'design-system', 'lab', 'media')
OUT = os.path.join(MEDIA, 'depth')

# id: (foto de origem, caixa x0, y0, x1, y1 em 0–1 que indica o objeto ao SAM, recorte).
PHOTOS = {
    'luz': ('luz-de-estudio-poster.webp', (0.32, 0.0, 0.68, 0.89), 'birefnet'),
    'bravo': ('industrial/bravo-wide.webp', (0.07, 0.11, 0.915, 0.94), 'birefnet'),
    'retrato': ('portraits/environmental.webp', (0.0, 0.12, 1.0, 1.0), 'birefnet-portrait'),
}
# Largura de trabalho (fotos maiores são reduzidas, nunca ampliadas) e dos mapas auxiliares.
WIDTH = 1280
MAP_WIDTH = 640
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


def normalized(rgb, size):
    x = cv2.resize(rgb, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    return ((x - MEAN) / STD).transpose(2, 0, 1)[None]


def estimate_depth(session, rgb):
    h, w = rgb.shape[:2]
    th = 518
    tw = int(round(th * w / h / 14)) * 14
    d = session.run(None, {'pixel_values': normalized(rgb, (tw, th))})[0][0]
    d = cv2.resize(d, (w, h), interpolation=cv2.INTER_CUBIC)
    lo, hi = np.percentile(d, 1), np.percentile(d, 99)
    return np.clip((d - lo) / max(hi - lo, 1e-6), 0, 1)  # 1 = perto


def sam_mask(encoder, decoder, rgb, box):
    h, w = rgb.shape[:2]
    emb = encoder.run(None, {'pixel_values': normalized(rgb, (1024, 1024))})
    x0, y0, x1, y1 = (v * 1024 for v in box)
    center = [[[[(x0 + x1) / 2, (y0 + y1) / 2]]]]
    out = decoder.run(None, {
        'input_points': np.array(center, np.float32),
        'input_labels': np.array([[[1]]], np.int64),
        'input_boxes': np.array([[[x0, y0, x1, y1]]], np.float32),
        'image_embeddings.0': emb[0],
        'image_embeddings.1': emb[1],
        'image_embeddings.2': emb[2],
    })
    best = out[1][0, 0, int(np.argmax(out[0][0, 0]))]
    return (cv2.resize(best, (w, h), interpolation=cv2.INTER_LINEAR) > 0).astype(np.uint8)


def birefnet_alpha(session, rgb):
    h, w = rgb.shape[:2]
    a = session.run(None, {'input_image': normalized(rgb, (1024, 1024))})[0][0, 0]
    if a.min() < 0 or a.max() > 1:
        a = 1 / (1 + np.exp(-a))
    return np.clip(cv2.resize(a, (w, h), interpolation=cv2.INTER_LINEAR), 0, 1)


def largest(mask):
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    if n <= 1:
        return mask.astype(np.uint8)
    return (labels == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)


def matte(sam, fine):
    """Alfa do BiRefNet só onde o SAM vê o objeto; a borda do SAM folga para o cabelo."""
    w = sam.shape[1]
    k = max(3, int(w * 0.02)) | 1
    gate = cv2.GaussianBlur(cv2.dilate(sam, np.ones((k, k), np.uint8)).astype(np.float32), (0, 0), k / 4)
    alpha = fine * gate
    solid = largest(alpha > 0.5)
    keep = cv2.dilate(solid, np.ones((k, k), np.uint8)).astype(np.float32)
    return solid, np.clip(alpha * keep, 0, 1)


def inpaint_lama(session, rgb, hole):
    h, w = rgb.shape[:2]
    img = cv2.resize(rgb, (512, 512), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    m = cv2.resize(hole.astype(np.float32), (512, 512), interpolation=cv2.INTER_NEAREST)
    out = session.run(None, {'image': img.transpose(2, 0, 1)[None], 'mask': m[None, None]})[0][0]
    out = out.transpose(1, 2, 0)
    if out.max() <= 1.5:
        out = out * 255.0
    filled = cv2.resize(np.clip(out, 0, 255).astype(np.uint8), (w, h), interpolation=cv2.INTER_CUBIC)
    soft = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 2.0)[..., None]
    return (rgb * (1 - soft) + filled * soft).astype(np.uint8)


def extend_colors(rgb, solid):
    # Estende as cores do objeto para fora da borda: o alfa suave não puxa a cor do fundo.
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    bgr[solid == 0] = 0
    filled = cv2.inpaint(bgr, ((solid == 0) * 255).astype(np.uint8), 5, cv2.INPAINT_TELEA)
    return cv2.cvtColor(np.where(solid[..., None] > 0, bgr, filled), cv2.COLOR_BGR2RGB)


def to8(values):
    return (np.clip(values, 0, 1) * 255).round().astype(np.uint8)


def layer_depths(depth, hole, solid):
    h, w = depth.shape
    bg = depth.copy()
    visible = hole == 0
    for y in range(h):
        row = visible[y]
        if row.any():
            bg[y, ~row] = np.median(depth[y, row])
    bg = cv2.GaussianBlur(bg, (0, 0), 12)
    ys, xs = np.nonzero(solid)
    a = np.column_stack([xs / w, ys / h, np.ones_like(xs, dtype=np.float64)])
    coef, *_ = np.linalg.lstsq(a, depth[ys, xs].astype(np.float64), rcond=None)
    gy, gx = np.mgrid[0:h, 0:w]
    fg = (coef[0] * gx / w + coef[1] * gy / h + coef[2]).astype(np.float32)
    return bg, fg


def _marigold_run(kind, rgb):
    import diffusers
    import torch

    torch.set_num_threads(os.cpu_count() or 4)
    cls, repo = {
        'normals': (diffusers.MarigoldNormalsPipeline, 'prs-eth/marigold-normals-v1-1'),
        'iid': (diffusers.MarigoldIntrinsicsPipeline, 'prs-eth/marigold-iid-lighting-v1-1'),
    }[kind]
    pipe = cls.from_pretrained(repo)
    out = pipe(
        Image.fromarray(rgb),
        processing_resolution=768,
        num_inference_steps=4,
        ensemble_size=1,
        generator=torch.Generator().manual_seed(0),
    ).prediction
    # Normais: x direita, y cima, z para a câmera. IID: albedo, sombreamento, resíduo.
    return (out[0] if kind == 'normals' else out[1].mean(axis=2)).astype(np.float32)


def marigold(rgb):
    """Normais e sombreamento. Cada pipeline (fp32 em CPU) roda num processo próprio, que devolve
    a memória ao terminar."""
    import multiprocessing as mp

    with mp.get_context('spawn').Pool(1, maxtasksperchild=1) as pool:
        normals = pool.apply(_marigold_run, ('normals', rgb))
    with mp.get_context('spawn').Pool(1, maxtasksperchild=1) as pool:
        shading = pool.apply(_marigold_run, ('iid', rgb))
    return normals, shading


def light_maps(normals, shading, solid, hole, size):
    """Texturas de luz das duas camadas: RG = normal x/y (z > 0, para a câmera), B = sombreamento."""
    n = cv2.resize(normals, size, interpolation=cv2.INTER_AREA)
    n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
    s = cv2.resize(shading, size, interpolation=cv2.INTER_AREA)
    s = cv2.GaussianBlur(s, (0, 0), 1.0)
    enc = np.dstack([to8(n[..., :2] * 0.5 + 0.5), to8(s)])
    # Filtro bilateral: tira o ruído do cabelo e da textura sem borrar o contorno das formas.
    enc = np.dstack([cv2.bilateralFilter(enc[..., c], 7, 25, 3) for c in range(3)])
    # Fundo: o que fica sob o objeto é completado a partir do que está em volta.
    hole_s = cv2.resize(hole, size, interpolation=cv2.INTER_NEAREST)
    hole_s = (cv2.dilate(hole_s, np.ones((5, 5), np.uint8)) * 255).astype(np.uint8)
    bg = np.dstack([cv2.inpaint(enc[..., c], hole_s, 9, cv2.INPAINT_TELEA) for c in range(3)])
    # Objeto: a normal fora dele repete a da borda, para o alfa suave não pegar a do fundo.
    solid_s = cv2.resize(solid, size, interpolation=cv2.INTER_NEAREST)
    outside = ((solid_s == 0) * 255).astype(np.uint8)
    fg = np.dstack([cv2.inpaint(enc[..., c], outside, 5, cv2.INPAINT_TELEA) for c in range(3)])
    fg = np.where(solid_s[..., None] > 0, enc, fg)
    return bg.astype(np.uint8), fg.astype(np.uint8)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--models', required=True)
    parser.add_argument('--only')
    args = parser.parse_args()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = os.cpu_count() or 4
    opts.enable_cpu_mem_arena = False

    def run(name, fn, *inputs):
        # Um modelo por vez na memória: SAM, BiRefNet e Marigold juntos não cabem em 16 GB.
        session = ort.InferenceSession(os.path.join(args.models, name), opts)
        try:
            return fn(session, *inputs)
        finally:
            del session

    os.makedirs(OUT, exist_ok=True)
    for pid, (src, box, refiner) in PHOTOS.items():
        if args.only and pid != args.only:
            continue
        rgb = np.array(Image.open(os.path.join(MEDIA, src)).convert('RGB'))
        if rgb.shape[1] > WIDTH:
            h = int(round(rgb.shape[0] * WIDTH / rgb.shape[1]))
            rgb = cv2.resize(rgb, (WIDTH, h), interpolation=cv2.INTER_LANCZOS4)
        size = (MAP_WIDTH, int(round(MAP_WIDTH * rgb.shape[0] / rgb.shape[1])))
        normals, shading = marigold(rgb)
        depth = run('depth_small.onnx', estimate_depth, rgb)
        sam = run('sam2/vision_encoder.onnx', lambda enc: run(
            'sam2/prompt_encoder_mask_decoder.onnx', lambda dec: sam_mask(enc, dec, rgb, box)
        ))
        solid, alpha = matte(sam, run(f'{refiner}/model.onnx', birefnet_alpha, rgb))
        k = max(3, int(rgb.shape[1] * 0.03)) | 1
        hole = cv2.dilate((alpha > 0.02).astype(np.uint8), np.ones((k, k), np.uint8))
        bg = run('lama.onnx', inpaint_lama, rgb, hole)
        bg_depth, fg_depth = layer_depths(depth, hole, solid)
        fg = extend_colors(rgb, (alpha > 0.5).astype(np.uint8))
        bg_light, fg_light = light_maps(normals, shading, solid, hole, size)

        Image.fromarray(bg).save(os.path.join(OUT, f'{pid}-bg.webp'), quality=82, method=6)
        Image.fromarray(np.dstack([fg, to8(alpha)]), 'RGBA').save(
            os.path.join(OUT, f'{pid}-fg.webp'), quality=82, alpha_quality=100, method=6
        )
        packed = np.dstack([
            cv2.resize(to8(bg_depth), size, interpolation=cv2.INTER_AREA),
            cv2.resize(to8(fg_depth), size, interpolation=cv2.INTER_AREA),
            np.zeros(size[::-1], np.uint8),
        ])
        Image.fromarray(packed).save(os.path.join(OUT, f'{pid}-depth.webp'), lossless=True)
        for name, data in (('bg-light', bg_light), ('fg-light', fg_light)):
            Image.fromarray(data).save(os.path.join(OUT, f'{pid}-{name}.webp'), quality=92, method=6)
        print(pid, 'objeto', round(float(solid.mean()), 3), flush=True)


if __name__ == '__main__':
    main()
