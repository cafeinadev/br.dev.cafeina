"""Camadas 2.5D com luz para o Depth Parallax do /lab/vfx/ (preparação offline, fora do build).

Para cada foto:
  1. Recorte: SAM 2.1 escolhe o objeto a partir da caixa de direção de arte e o BiRefNet dá a
     borda fina (cabelo, alfa suave). O alfa final é o do BiRefNet dentro da máscara do SAM.
  2. Fundo: LaMa preenche o que o objeto esconde.
  3. Profundidade: Depth Anything V2 Small. O fundo fica plano por linha sob o objeto e o objeto
     vira um plano ajustado por mínimos quadrados (anda como corpo rígido, sem ondular).
  4. Luz: Marigold Normals dá as normais e o Marigold IID (lighting) separa o sombreamento
     original. O shader troca esse sombreamento por um novo, com a luz seguindo o ponteiro.

Saída em apps/lab/media/depth/:
  <id>-bg.webp        fundo preenchido (RGB)
  <id>-fg.webp        objeto com alfa (RGBA), cores estendidas para fora da borda
  <id>-depth.webp     R = profundidade do fundo, G = do objeto (lossless)
  <id>-bg-light.webp  RG = normal x/y do fundo (completada sob o objeto), B = sombreamento
  <id>-fg-light.webp  RG = normal x/y do objeto, B = sombreamento (sem alfa: o navegador
                      pré-multiplica o alfa e perderia precisão nas normais)

Uso: .venv-depth/bin/python scripts/depth/depth_layers.py --models DIR [--only id]
     .venv-depth/bin/python scripts/depth/depth_layers.py --manifest-only [--only id]
DIR precisa ter os ONNX listados em scripts/depth/sources.json (com revisão, SHA-256 e licença
registrados lá; fetch_models.py baixa e confere para inputs/models). O Marigold vem do Hugging
Face pelo diffusers, fixado pela revisão do repositório em sources.json.
Dependências: scripts/depth/requirements.in -> requirements.txt (lock com hashes). Python fixado
em scripts/pipelines.lock.json. Use --offline com HF_HUB_OFFLINE=1 para rodar sem rede.
O manifesto de procedência (parâmetros, semente, dimensões, hashes das saídas e tolerâncias)
é escrito ao lado das saídas em manifest.json e validado por npm run provenance:check.
A saída é versionada; o site não precisa do Python.
"""
import argparse
import datetime
import hashlib
import importlib.metadata
import json
import os
import platform
import sys

from PIL import Image

# OpenCV, NumPy e ONNX Runtime só são exigidos num run real: sem eles, --manifest-only ainda
# funciona em qualquer máquina com Python e Pillow (main() recusa o resto).
try:
    import cv2
    import numpy as np
    import onnxruntime as ort
except ImportError as error:  # pragma: no cover - depende do ambiente
    cv2 = np = ort = None
    RUNTIME_ERROR = error
else:
    RUNTIME_ERROR = None

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MEDIA = os.path.join(ROOT, 'apps', 'lab', 'media')
OUT = os.path.join(MEDIA, 'depth')
LOCK = os.path.join(ROOT, 'scripts', 'pipelines.lock.json')
SOURCES = os.path.join(ROOT, 'scripts', 'depth', 'sources.json')
REQUIREMENTS = os.path.join(ROOT, 'scripts', 'depth', 'requirements.txt')
SCRIPT = os.path.relpath(os.path.abspath(__file__), ROOT).replace(os.sep, '/')
DIRECT_PACKAGES = (
    'torch',
    'diffusers',
    'transformers',
    'onnxruntime',
    'numpy',
    'opencv-python-headless',
    'pillow',
)

# id: (foto de origem, caixa x0, y0, x1, y1 em 0–1 que indica o objeto ao SAM, recorte).
PHOTOS = {
    'luz': ('luz-de-estudio-poster.webp', (0.32, 0.0, 0.68, 0.89), 'birefnet'),
    'bravo': ('industrial/bravo-wide.webp', (0.07, 0.11, 0.915, 0.94), 'birefnet'),
    'retrato': ('portraits/environmental.webp', (0.0, 0.12, 1.0, 1.0), 'birefnet-portrait'),
}
# Largura de trabalho (fotos maiores são reduzidas, nunca ampliadas) e dos mapas auxiliares.
WIDTH = 1280
MAP_WIDTH = 640
SEED = 0
MARIGOLD_RESOLUTION = 768
MARIGOLD_STEPS = 4
MARIGOLD_ENSEMBLE = 1
MEAN = np.array([0.485, 0.456, 0.406], np.float32) if np is not None else None
STD = np.array([0.229, 0.224, 0.225], np.float32) if np is not None else None
# Parâmetros fixos de cada saída WebP, registrados no manifesto.
WEBP_OUTPUTS = (
    ('bg', {'quality': 82, 'method': 6}),
    ('fg', {'quality': 82, 'alpha_quality': 100, 'method': 6}),
    ('depth', {'lossless': True}),
    ('bg-light', {'quality': 92, 'method': 6}),
    ('fg-light', {'quality': 92, 'method': 6}),
)
DETERMINISM = 'tolerance'
TOLERANCE_SOURCE = 'scripts/pipelines.lock.json'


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


def _marigold_run(kind, rgb, threads, revision):
    import diffusers
    import torch

    torch.set_num_threads(threads)
    torch.manual_seed(SEED)
    cls, repo = {
        'normals': (diffusers.MarigoldNormalsPipeline, 'prs-eth/marigold-normals-v1-1'),
        'iid': (diffusers.MarigoldIntrinsicsPipeline, 'prs-eth/marigold-iid-lighting-v1-1'),
    }[kind]
    pipe = cls.from_pretrained(repo, revision=revision)
    out = pipe(
        Image.fromarray(rgb),
        processing_resolution=MARIGOLD_RESOLUTION,
        num_inference_steps=MARIGOLD_STEPS,
        ensemble_size=MARIGOLD_ENSEMBLE,
        generator=torch.Generator().manual_seed(SEED),
    ).prediction
    # Normais: x direita, y cima, z para a câmera. IID: albedo, sombreamento, resíduo.
    return (out[0] if kind == 'normals' else out[1].mean(axis=2)).astype(np.float32)


def marigold(rgb, threads, revisions):
    """Normais e sombreamento. Cada pipeline (fp32 em CPU) roda num processo próprio, que devolve
    a memória ao terminar."""
    import multiprocessing as mp

    with mp.get_context('spawn').Pool(1, maxtasksperchild=1) as pool:
        normals = pool.apply(_marigold_run, ('normals', rgb, threads, revisions['normals']))
    with mp.get_context('spawn').Pool(1, maxtasksperchild=1) as pool:
        shading = pool.apply(_marigold_run, ('iid', rgb, threads, revisions['iid']))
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


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def read_json(path):
    with open(path, encoding='utf-8') as handle:
        return json.load(handle)


def pinned_packages(verify_installed):
    """Versões fixas de requirements.txt; num run real, falha se o ambiente divergir do lock."""
    pins = {}
    with open(REQUIREMENTS, encoding='utf-8') as handle:
        for line in handle:
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            name, sep, rest = line.partition('==')
            if not sep:
                continue
            pins[name.split('[')[0].lower()] = rest.split()[0].rstrip('\\')
    packages = {}
    for name in DIRECT_PACKAGES:
        expected = pins.get(name)
        if not expected:
            raise SystemExit(f'Pacote {name} ausente em {SCRIPT}: requirements.txt')
        if verify_installed:
            actual = importlib.metadata.version(name)
            if actual != expected:
                raise SystemExit(
                    f'{name} instalado é {actual}, mas o lock fixa {expected}. '
                    'Instale com pip install --require-hashes -r scripts/depth/requirements.txt.'
                )
        packages[name] = expected
    return packages


def verify_models(models_dir, sources, photo_ids):
    """Confere bytes e SHA-256 dos ONNX usados pelas fotos selecionadas."""
    needed = {
        'depth_small.onnx',
        'sam2/vision_encoder.onnx',
        'sam2/vision_encoder.onnx_data',
        'sam2/prompt_encoder_mask_decoder.onnx',
        'sam2/prompt_encoder_mask_decoder.onnx_data',
        'lama.onnx',
    }
    for pid in photo_ids:
        needed.add(f'{PHOTOS[pid][2]}/model.onnx')
    checked = 0
    for model in sources['models']:
        for item in model['files']:
            local = item.get('localPath')
            if not local or local not in needed:
                continue
            path = os.path.join(models_dir, local)
            if not os.path.isfile(path):
                raise SystemExit(
                    f'Modelo ausente: {path}. Rode scripts/depth/fetch_models.py --out {models_dir}.'
                )
            size = os.path.getsize(path)
            if size != item['bytes']:
                raise SystemExit(f'Modelo {local} tem {size} B, esperado {item["bytes"]} B.')
            digest = sha256_file(path)
            if digest != item['sha256']:
                raise SystemExit(f'SHA-256 de {local} divergente: {digest}.')
            checked += 1
    return checked


def inputs_manifest(sources):
    entries = []
    for item in sources['inputs']:
        path = os.path.join(ROOT, item['path'])
        if not os.path.isfile(path):
            raise SystemExit(f'Arquivo de entrada ausente: {item["path"]}')
        entries.append({
            'path': item['path'],
            'sha256': sha256_file(path),
            'bytes': os.path.getsize(path),
            'license': item['license'],
            'note': item.get('note', ''),
        })
    return entries


def output_files(pid):
    return [
        (f'{pid}-{name}.webp', name, layer)
        for name, layer in (
            ('bg', 'background'),
            ('fg', 'foreground'),
            ('depth', 'depth'),
            ('bg-light', 'background-light'),
            ('fg-light', 'foreground-light'),
        )
    ]


def describe_outputs(out_dir, photo_ids):
    webp_parameters = dict(WEBP_OUTPUTS)
    outputs = []
    for pid in photo_ids:
        for filename, name, layer in output_files(pid):
            path = os.path.join(out_dir, filename)
            if not os.path.isfile(path):
                raise SystemExit(f'Saída ausente: {path}')
            with Image.open(path) as image:
                width, height = image.size
            outputs.append({
                'file': filename,
                'photo': pid,
                'kind': 'webp',
                'layer': layer,
                'width': width,
                'height': height,
                'bytes': os.path.getsize(path),
                'sha256': sha256_file(path),
                'determinism': DETERMINISM,
                'parameters': webp_parameters[name],
            })
    return outputs


def parameters_manifest(threads, photo_ids, existing=None):
    photos = {}
    if existing:
        photos.update(existing.get('parameters', {}).get('photos', {}))
    for pid in photo_ids:
        src, box, refiner = PHOTOS[pid]
        photos[pid] = {
            'source': os.path.relpath(os.path.join(MEDIA, src), ROOT).replace(os.sep, '/'),
            'box': [round(float(value), 6) for value in box],
            'refiner': refiner,
        }
    return {
        'seed': SEED,
        'width': WIDTH,
        'mapWidth': MAP_WIDTH,
        'threads': threads,
        'marigold': {
            'resolution': MARIGOLD_RESOLUTION,
            'steps': MARIGOLD_STEPS,
            'ensemble': MARIGOLD_ENSEMBLE,
        },
        'modelInputs': {
            'depthHeight': 518,
            'depthWidthMultiple': 14,
            'samSize': 1024,
            'birefnetSize': 1024,
            'lamaSize': 512,
        },
        'webp': {name: options for name, options in WEBP_OUTPUTS},
        'photos': photos,
    }


def write_manifest(path, args, lock, sources, photo_ids, existing=None):
    outputs = describe_outputs(args.out, photo_ids)
    if existing:
        outputs.extend(
            item for item in existing.get('outputs', [])
            if item.get('photo') not in photo_ids
        )
    outputs.sort(key=lambda item: item['file'])
    # --manifest-only não roda o pipeline: Python, plataforma e threads continuam os da última
    # geração, e só hashes, entradas e scripts são refeitos (útil num ajuste que não muda a saída).
    previous_tools = (existing or {}).get('tools', {}) if args.manifest_only else {}
    threads = args.threads
    if args.manifest_only and existing:
        threads = existing.get('parameters', {}).get('threads', threads)
    manifest = {
        'schemaVersion': 1,
        'pipeline': {
            'name': 'depth-layers',
            'script': SCRIPT,
            'sha256': sha256_file(os.path.join(ROOT, SCRIPT)),
        },
        'generatedAt': datetime.datetime.now(datetime.timezone.utc)
        .isoformat(timespec='seconds')
        .replace('+00:00', 'Z'),
        'tools': {
            'python': previous_tools.get('python', platform.python_version()),
            'platform': previous_tools.get('platform', platform.platform()),
            'packages': pinned_packages(verify_installed=not args.manifest_only),
            'requirements': {
                'file': 'scripts/depth/requirements.txt',
                'sha256': sha256_file(REQUIREMENTS),
            },
            'sources': {
                'file': 'scripts/depth/sources.json',
                'sha256': sha256_file(SOURCES),
            },
        },
        'determinism': {
            'policy': 'hash SHA-256 exato quando possível; se divergir, aplicar a tolerância do lock',
            'exactHashOutputs': sorted(
                item['file'] for item in outputs if item['determinism'] == 'hash'
            ),
            'tolerance': lock['tolerance'],
            'toleranceSource': TOLERANCE_SOURCE,
        },
        'models': sources['models'],
        'inputs': inputs_manifest(sources),
        'parameters': parameters_manifest(threads, photo_ids, existing),
        'outputs': outputs,
    }
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--models')
    parser.add_argument('--only')
    parser.add_argument('--out', default=OUT)
    parser.add_argument('--manifest')
    parser.add_argument('--manifest-only', action='store_true')
    parser.add_argument('--threads', type=int, default=os.cpu_count() or 4)
    parser.add_argument('--offline', action='store_true')
    args = parser.parse_args()
    if args.only and args.only not in PHOTOS:
        parser.error(f'--only deve ser um de: {", ".join(PHOTOS)}')
    if not args.manifest_only and not args.models:
        parser.error('--models é obrigatório (ou use --manifest-only)')
    if args.threads < 1:
        parser.error('--threads precisa ser >= 1')
    if args.offline:
        os.environ['HF_HUB_OFFLINE'] = '1'
        os.environ['TRANSFORMERS_OFFLINE'] = '1'
        os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
    args.out = os.path.abspath(args.out)
    manifest_path = os.path.abspath(args.manifest or os.path.join(args.out, 'manifest.json'))
    existing = read_json(manifest_path) if os.path.isfile(manifest_path) else None
    lock = read_json(LOCK)
    sources = read_json(SOURCES)
    photo_ids = [args.only] if args.only else list(PHOTOS)

    if args.manifest_only:
        write_manifest(manifest_path, args, lock, sources, photo_ids, existing)
        print(f'Manifesto: {manifest_path}', flush=True)
        return

    os.makedirs(args.out, exist_ok=True)
    if RUNTIME_ERROR is not None:
        raise SystemExit(
            f'{RUNTIME_ERROR}. Instale o ambiente fixado: '
            'pip install --require-hashes -r scripts/depth/requirements.txt.'
        )
    pinned_packages(verify_installed=True)
    checked = verify_models(args.models, sources, photo_ids)
    print(f'Modelos ONNX conferidos: {checked}', flush=True)
    revisions = {
        'normals': next(m['revision'] for m in sources['models'] if m['id'] == 'marigold-normals'),
        'iid': next(m['revision'] for m in sources['models'] if m['id'] == 'marigold-iid-lighting'),
    }

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = args.threads
    opts.enable_cpu_mem_arena = False

    def run(name, fn, *inputs):
        # Um modelo por vez na memória: SAM, BiRefNet e Marigold juntos não cabem em 16 GB.
        session = ort.InferenceSession(os.path.join(args.models, name), opts)
        try:
            return fn(session, *inputs)
        finally:
            del session

    for pid in photo_ids:
        src, box, refiner = PHOTOS[pid]
        rgb = np.array(Image.open(os.path.join(MEDIA, src)).convert('RGB'))
        if rgb.shape[1] > WIDTH:
            h = int(round(rgb.shape[0] * WIDTH / rgb.shape[1]))
            rgb = cv2.resize(rgb, (WIDTH, h), interpolation=cv2.INTER_LANCZOS4)
        size = (MAP_WIDTH, int(round(MAP_WIDTH * rgb.shape[0] / rgb.shape[1])))
        normals, shading = marigold(rgb, args.threads, revisions)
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

        Image.fromarray(bg).save(os.path.join(args.out, f'{pid}-bg.webp'), quality=82, method=6)
        Image.fromarray(np.dstack([fg, to8(alpha)]), 'RGBA').save(
            os.path.join(args.out, f'{pid}-fg.webp'), quality=82, alpha_quality=100, method=6
        )
        packed = np.dstack([
            cv2.resize(to8(bg_depth), size, interpolation=cv2.INTER_AREA),
            cv2.resize(to8(fg_depth), size, interpolation=cv2.INTER_AREA),
            np.zeros(size[::-1], np.uint8),
        ])
        Image.fromarray(packed).save(os.path.join(args.out, f'{pid}-depth.webp'), lossless=True)
        for name, data in (('bg-light', bg_light), ('fg-light', fg_light)):
            Image.fromarray(data).save(os.path.join(args.out, f'{pid}-{name}.webp'), quality=92, method=6)
        print(pid, 'objeto', round(float(solid.mean()), 3), flush=True)

    write_manifest(manifest_path, args, lock, sources, photo_ids, existing)
    print(f'Manifesto: {manifest_path}', flush=True)


if __name__ == '__main__':
    main()
