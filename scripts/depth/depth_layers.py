"""Camadas 2.5D para o Depth Parallax do /lab/vfx/ (preparação offline, fora do build).

Para cada foto: mapa de profundidade com Depth Anything V2 (ONNX), recorte do primeiro plano
pela profundidade refinado com GrabCut (borda segue a cor), fundo atrás do recorte preenchido
com LaMa (ONNX) e profundidade do fundo completada. Saída em src/design-system/lab/media/depth/:
  <id>-bg.webp     fundo preenchido (RGB)
  <id>-fg.webp     primeiro plano com alfa (RGBA), cores estendidas para fora da borda
  <id>-depth.webp  R = profundidade do fundo, G = profundidade do primeiro plano (lossless)

Uso: python scripts/depth/depth_layers.py --models DIR [--only id]
DIR precisa ter depth_base.onnx (onnx-community/depth-anything-v2-base) e lama.onnx
(Carve/LaMa-ONNX, lama_fp32.onnx). Dependências: onnxruntime, numpy, opencv-python-headless,
pillow. A saída é determinística e versionada; o site não precisa do Python.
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

# id: (foto de origem, caixas x0, y0, x1, y1 em 0–1 onde o objeto pode estar). A profundidade
# sozinha não separa o objeto do chão logo à frente dele (os dois estão "perto"): a direção de
# arte marca a região do objeto, como num roto grosso, e a profundidade e o GrabCut fazem a borda.
PHOTOS = {
    'luz': ('luz-de-estudio-poster.webp', [(0.32, 0.0, 0.68, 0.66), (0.385, 0.62, 0.615, 0.89)]),
    'bravo': ('industrial/bravo-wide.webp', [(0.07, 0.11, 0.915, 0.94)]),
    'retrato': ('portraits/environmental.webp', [(0.0, 0.12, 1.0, 1.0)]),
}
# Largura de trabalho (fotos maiores são reduzidas, nunca ampliadas) e do mapa de profundidade.
WIDTH = 1280
DEPTH_WIDTH = 640
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


def estimate_depth(session, rgb):
    h, w = rgb.shape[:2]
    th = 518
    tw = int(round(th * w / h / 14)) * 14
    x = cv2.resize(rgb, (tw, th), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255.0
    x = ((x - MEAN) / STD).transpose(2, 0, 1)[None]
    d = session.run(None, {'pixel_values': x})[0][0]
    d = cv2.resize(d, (w, h), interpolation=cv2.INTER_CUBIC)
    lo, hi = np.percentile(d, 1), np.percentile(d, 99)
    return np.clip((d - lo) / max(hi - lo, 1e-6), 0, 1)  # 1 = perto


def otsu(values):
    v = (values * 255).astype(np.uint8)
    t, _ = cv2.threshold(v, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return t / 255.0


def largest(mask):
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    if n <= 1:
        return mask.astype(np.uint8)
    return (labels == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)


def foreground_mask(rgb, depth, boxes):
    h, w = depth.shape
    above = np.zeros(depth.shape, np.uint8)
    for x0, y0, x1, y1 in boxes:
        above[int(y0 * h) : int(round(y1 * h)), int(x0 * w) : int(round(x1 * w))] = 1
    rough = largest((depth > otsu(depth)) & (above > 0))
    rough = cv2.morphologyEx(rough, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    sure = cv2.erode(rough, np.ones((25, 25), np.uint8))
    gc = np.full(depth.shape, cv2.GC_PR_BGD, np.uint8)
    gc[rough > 0] = cv2.GC_PR_FGD
    gc[sure > 0] = cv2.GC_FGD
    gc[cv2.dilate(rough, np.ones((61, 61), np.uint8)) == 0] = cv2.GC_BGD
    gc[above == 0] = cv2.GC_BGD
    bgd = np.zeros((1, 65), np.float64)
    fgd = np.zeros((1, 65), np.float64)
    cv2.grabCut(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), gc, None, bgd, fgd, 6, cv2.GC_INIT_WITH_MASK)
    mask = largest(np.isin(gc, (cv2.GC_FGD, cv2.GC_PR_FGD)))
    # Preenche buracos internos (vidro, janelas) para o objeto andar inteiro.
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    solid = np.zeros_like(mask)
    cv2.drawContours(solid, contours, -1, 1, thickness=cv2.FILLED)
    # Alfa com borda de ~1,5 px, sem halo.
    alpha = cv2.GaussianBlur(solid.astype(np.float32), (0, 0), 0.9)
    return solid, np.clip(alpha, 0, 1)


def inpaint_lama(session, rgb, hole):
    h, w = rgb.shape[:2]
    img = cv2.resize(rgb, (512, 512), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    m = cv2.resize(hole.astype(np.float32), (512, 512), interpolation=cv2.INTER_NEAREST)
    out = session.run(None, {'image': img.transpose(2, 0, 1)[None], 'mask': m[None, None]})[0][0]
    out = out.transpose(1, 2, 0)
    if out.max() <= 1.5:
        out = out * 255.0
    filled = cv2.resize(np.clip(out, 0, 255).astype(np.uint8), (w, h), interpolation=cv2.INTER_CUBIC)
    # Mantém os pixels originais fora do buraco; costura suave na borda.
    soft = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 2.0)[..., None]
    return (rgb * (1 - soft) + filled * soft).astype(np.uint8)


def extend_colors(rgb, solid):
    # Estende as cores do objeto para fora da borda: o alfa suave não puxa a cor do fundo.
    outside = (cv2.dilate(solid, np.ones((7, 7), np.uint8)) - solid).astype(np.uint8)
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    bgr[solid == 0] = 0
    filled = cv2.inpaint(bgr, ((solid == 0) * 255).astype(np.uint8), 5, cv2.INPAINT_TELEA)
    out = np.where(outside[..., None] > 0, filled, bgr)
    return cv2.cvtColor(out, cv2.COLOR_BGR2RGB)


def to8(values):
    return (np.clip(values, 0, 1) * 255).round().astype(np.uint8)


def layer_depths(depth, hole, solid):
    """Profundidade de cada camada, sem as texturas da foto (que entortariam letras e bordas).

    Fundo: sob o objeto, cada linha recebe a mediana da profundidade visível na mesma linha (o
    chão e o horizonte continuam planos atrás do objeto), depois suavizada.
    Objeto: um plano ajustado por mínimos quadrados à profundidade dele, então ele anda como um
    corpo rígido com a inclinação real, sem ondular.
    """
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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--models', required=True)
    parser.add_argument('--only')
    args = parser.parse_args()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = os.cpu_count() or 4
    depth_s = ort.InferenceSession(os.path.join(args.models, 'depth_base.onnx'), opts)
    lama_s = ort.InferenceSession(os.path.join(args.models, 'lama.onnx'), opts)
    os.makedirs(OUT, exist_ok=True)
    for pid, (src, boxes) in PHOTOS.items():
        if args.only and pid != args.only:
            continue
        rgb = np.array(Image.open(os.path.join(MEDIA, src)).convert('RGB'))
        if rgb.shape[1] > WIDTH:
            h = int(round(rgb.shape[0] * WIDTH / rgb.shape[1]))
            rgb = cv2.resize(rgb, (WIDTH, h), interpolation=cv2.INTER_LANCZOS4)
        depth = estimate_depth(depth_s, rgb)
        solid, alpha = foreground_mask(rgb, depth, boxes)
        hole = cv2.dilate(solid, np.ones((31, 31), np.uint8))
        bg = inpaint_lama(lama_s, rgb, hole)
        bg_depth, fg_depth = layer_depths(depth, hole, solid)
        depth_size = (DEPTH_WIDTH, int(round(DEPTH_WIDTH * rgb.shape[0] / rgb.shape[1])))
        fg = extend_colors(rgb, solid)
        Image.fromarray(bg).save(os.path.join(OUT, f'{pid}-bg.webp'), quality=82, method=6)
        rgba = np.dstack([fg, (alpha * 255).astype(np.uint8)])
        Image.fromarray(rgba, 'RGBA').save(
            os.path.join(OUT, f'{pid}-fg.webp'), quality=82, alpha_quality=100, method=6
        )
        packed = np.dstack([
            cv2.resize(to8(bg_depth), depth_size, interpolation=cv2.INTER_AREA),
            cv2.resize(to8(fg_depth), depth_size, interpolation=cv2.INTER_AREA),
            np.zeros(depth_size[::-1], np.uint8),
        ])
        Image.fromarray(packed).save(os.path.join(OUT, f'{pid}-depth.webp'), lossless=True)
        # Inspeção local (fora do repo).
        cv2.imwrite(f'/tmp/dp/{pid}-depthraw.png', to8(depth))
        print(pid, 'fg', round(float(solid.mean()), 3))


if __name__ == '__main__':
    main()
