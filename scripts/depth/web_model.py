"""Converte o Depth Anything V2 Small para o motor WebGPU do Lab (#211).

O navegador não usa ONNX: `apps/lab/local-depth-engine.ts` lê um arquivo próprio, com os pesos em
8 bits (uma escala por canal de saída) e a configuração da rede no cabeçalho. Este script gera esse
arquivo a partir dos pesos originais (Apache 2.0) e confere o resultado com uma implementação de
referência em NumPy, que também serve de gabarito para o teste do motor.

    python scripts/depth/web_model.py --weights model.safetensors --out inputs/models
    python scripts/depth/web_model.py --tiny tests/fixtures/local-depth
    python scripts/depth/web_model.py --weights model.safetensors --compare model.onnx --photo foto.webp

Só precisa de NumPy; `--compare` também usa onnxruntime e Pillow.

Formato (little-endian): "CDP1", tamanho do cabeçalho (u32), cabeçalho JSON e dados alinhados em 4
bytes. Cada tensor é [saída, altura, largura, entrada] com a entrada completada até múltiplo de 4;
os de 8 bits trazem antes as escalas float32, uma por saída, já multiplicadas por 127.
"""

import argparse
import hashlib
import json
import struct
from pathlib import Path

import numpy as np

MODEL_ID = "depth-anything-v2-small-int8"
MANIFEST = Path(__file__).resolve().parents[2] / "apps/lab/media/ai-models.json"
MAGIC = b"CDP1"
BASE = {"embed": 384, "layers": 12, "heads": 6, "patch": 14, "grid": 37, "taps": [3, 6, 9, 12],
        "neck": [48, 96, 192, 384], "fusion": 64, "head": 32}
TINY = {"embed": 16, "layers": 4, "heads": 2, "patch": 14, "grid": 5, "taps": [1, 2, 3, 4],
        "neck": [4, 8, 12, 16], "fusion": 8, "head": 4}
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


def read_safetensors(path):
    raw = Path(path).read_bytes()
    size = struct.unpack("<Q", raw[:8])[0]
    out = {}
    for name, info in json.loads(raw[8:8 + size]).items():
        if name == "__metadata__":
            continue
        assert info["dtype"] == "F32", name
        start, end = info["data_offsets"]
        out[name] = np.frombuffer(raw[8 + size + start:8 + size + end], "<f4").reshape(info["shape"])
    return out


def convert(source, config):
    """Nomes curtos e pesos em [saída, altura, largura, entrada]."""
    net = {}

    def linear(name, key, bias=True):
        net[name + ".w"] = source[key + ".weight"][:, None, None, :]
        if bias:
            net[name + ".b"] = source[key + ".bias"]

    def conv(name, key, bias=True, transpose=False):
        weight = source[key + ".weight"]
        weight = weight.transpose(1, 2, 3, 0) if transpose else weight.transpose(0, 2, 3, 1)
        net[name + ".w"] = weight
        if bias:
            net[name + ".b"] = source[key + ".bias"]

    embeddings = "backbone.embeddings."
    net["cls"] = source[embeddings + "cls_token"].reshape(-1)
    net["pos"] = source[embeddings + "position_embeddings"][0][:, None, None, :]
    conv("patch", embeddings + "patch_embeddings.projection")
    for i in range(config["layers"]):
        key = f"backbone.encoder.layer.{i}."
        for short, long in (("q", "attention.attention.query"), ("k", "attention.attention.key"),
                            ("v", "attention.attention.value"), ("o", "attention.output.dense"),
                            ("fc1", "mlp.fc1"), ("fc2", "mlp.fc2")):
            linear(f"l{i}.{short}", key + long)
        for n in (1, 2):
            net[f"l{i}.n{n}.w"] = source[f"{key}norm{n}.weight"]
            net[f"l{i}.n{n}.b"] = source[f"{key}norm{n}.bias"]
            net[f"l{i}.s{n}"] = source[f"{key}layer_scale{n}.lambda1"]
    net["norm.w"] = source["backbone.layernorm.weight"]
    net["norm.b"] = source["backbone.layernorm.bias"]
    for i in range(4):
        key = f"neck.reassemble_stage.layers.{i}."
        conv(f"r{i}.p", key + "projection")
        if i != 2:
            conv(f"r{i}.r", key + "resize", transpose=i < 2)
        conv(f"n{i}", f"neck.convs.{i}", bias=False)
        key = f"neck.fusion_stage.layers.{i}."
        conv(f"f{i}.p", key + "projection")
        for block in (1, 2):
            if i == 0 and block == 1:
                continue  # a primeira fusão não recebe resíduo, então estes pesos nunca rodam
            for c in (1, 2):
                conv(f"f{i}.{block}{c}", f"{key}residual_layer{block}.convolution{c}")
    for i in (1, 2, 3):
        conv(f"h{i}", f"head.conv{i}")
    return net


def tiny_source(config):
    """Pesos aleatórios com a mesma estrutura, para testar o motor sem baixar o modelo."""
    rng = np.random.default_rng(211)
    e, f, h = config["embed"], config["fusion"], config["head"]
    out = {}

    def put(key, *shape, bias=True, scale=1.0):
        fan_in = np.prod(shape[1:]) or 1
        out[key + ".weight"] = (rng.standard_normal(shape) * scale / np.sqrt(fan_in)).astype(np.float32)
        if bias:
            out[key + ".bias"] = (rng.standard_normal(shape[0]) * 0.1).astype(np.float32)

    base = "backbone.embeddings."
    out[base + "cls_token"] = rng.standard_normal((1, 1, e)).astype(np.float32)
    out[base + "position_embeddings"] = rng.standard_normal((1, config["grid"] ** 2 + 1, e)).astype(np.float32) * 0.5
    put(base + "patch_embeddings.projection", e, 3, config["patch"], config["patch"], scale=6)
    for i in range(config["layers"]):
        key = f"backbone.encoder.layer.{i}."
        for name in ("query", "key", "value"):
            put(f"{key}attention.attention.{name}", e, e, scale=1.5)
        put(key + "attention.output.dense", e, e)
        put(key + "mlp.fc1", e * 4, e)
        put(key + "mlp.fc2", e, e * 4)
        for n in (1, 2):
            out[f"{key}norm{n}.weight"] = (1 + rng.standard_normal(e) * 0.1).astype(np.float32)
            out[f"{key}norm{n}.bias"] = (rng.standard_normal(e) * 0.1).astype(np.float32)
            out[f"{key}layer_scale{n}.lambda1"] = (0.5 + rng.random(e) * 0.5).astype(np.float32)
    out["backbone.layernorm.weight"] = np.ones(e, np.float32)
    out["backbone.layernorm.bias"] = np.zeros(e, np.float32)
    for i, channels in enumerate(config["neck"]):
        key = f"neck.reassemble_stage.layers.{i}."
        put(key + "projection", channels, e, 1, 1)
        if i != 2:
            k = (4, 2, 0, 3)[i]
            put(key + "resize", channels, channels, k, k)
        put(f"neck.convs.{i}", f, channels, 3, 3, bias=False)
        key = f"neck.fusion_stage.layers.{i}."
        put(key + "projection", f, f, 1, 1)
        for block in (1, 2):
            for c in (1, 2):
                put(f"{key}residual_layer{block}.convolution{c}", f, f, 3, 3)
    put("head.conv1", h, f, 3, 3)
    put("head.conv2", h, h, 3, 3)
    put("head.conv3", 1, h, 1, 1)
    out["head.conv3.weight"] = np.abs(out["head.conv3.weight"])
    out["head.conv3.bias"] = np.full(1, 0.5, np.float32)
    return out


def quantize(weight):
    """8 bits simétricos, com uma escala por canal de saída."""
    peak = np.abs(weight).reshape(len(weight), -1).max(axis=1)
    peak = np.where(peak == 0, 1, peak).astype(np.float32)
    return np.rint(weight / peak[:, None, None, None] * 127).astype(np.int8), peak


def serialize(net, config):
    tensors, blobs, offset = {}, [], 0
    for name, value in net.items():
        if value.ndim == 1:
            data = value.astype("<f4").tobytes()
            tensors[name] = {"shape": [len(value)], "at": offset}
        else:
            values, peak = quantize(value)
            pad = -values.shape[3] % 4
            values = np.pad(values, ((0, 0), (0, 0), (0, 0), (0, pad)))
            data = peak.astype("<f4").tobytes() + values.tobytes()
            tensors[name] = {"shape": list(values.shape), "at": offset}
        blobs.append(data)
        offset += len(data)
    header = json.dumps({"config": config, "tensors": tensors}, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    return MAGIC + struct.pack("<I", len(header)) + header + b"".join(blobs)


def dequantized(net):
    out = {}
    for name, value in net.items():
        if value.ndim > 1:
            values, peak = quantize(value)
            value = values.astype(np.float32) * (peak / 127)[:, None, None, None]
        out[name] = value
    return out


# --- referência em NumPy: tudo em [altura, largura, canais] ---


def conv2d(x, weight, bias=None, stride=1, pad=0):
    k = weight.shape[1]
    x = np.pad(x, ((pad, pad), (pad, pad), (0, 0)))
    windows = np.lib.stride_tricks.sliding_window_view(x, (k, k), axis=(0, 1))[::stride, ::stride]
    h, w = windows.shape[:2]
    flat = windows.transpose(0, 1, 3, 4, 2).reshape(h * w, -1)
    out = (flat @ weight.reshape(len(weight), -1).T).reshape(h, w, -1)
    return out if bias is None else out + bias


def conv_transpose(x, weight, bias):
    """Passo igual ao núcleo: cada pixel da entrada vira um bloco."""
    k = weight.shape[1]
    out = np.einsum("yxi,oabi->yaxbo", x, weight, optimize=True)
    h, w = x.shape[:2]
    return out.reshape(h * k, w * k, -1) + bias


def resize(x, h, w):
    """Bilinear com os cantos alinhados."""
    def axis(size, target):
        at = np.arange(target) * ((size - 1) / max(target - 1, 1))
        low = np.minimum(np.floor(at).astype(int), size - 1)
        return low, np.minimum(low + 1, size - 1), (at - low).astype(np.float32)
    y0, y1, fy = axis(x.shape[0], h)
    x0, x1, fx = axis(x.shape[1], w)
    fx, fy = fx[None, :, None], fy[:, None, None]
    top = x[y0][:, x0] * (1 - fx) + x[y0][:, x1] * fx
    bottom = x[y1][:, x0] * (1 - fx) + x[y1][:, x1] * fx
    return top * (1 - fy) + bottom * fy


def resize_positions(pos, grid, h, w):
    """Bicúbica do PyTorch (a = -0,75), só quando a grade muda."""
    table = pos.reshape(grid, grid, -1)
    if (h, w) == (grid, grid):
        return table

    def matrix(target):
        out = np.zeros((target, grid), np.float32)
        for i in range(target):
            at = (i + 0.5) * grid / target - 0.5
            base = int(np.floor(at))
            for j in range(-1, 3):
                d = abs(at - base - j)
                a = -0.75
                value = (a + 2) * d ** 3 - (a + 3) * d ** 2 + 1 if d <= 1 else a * (d ** 3 - 5 * d ** 2 + 8 * d - 4)
                out[i, min(max(base + j, 0), grid - 1)] += value
        return out
    return np.einsum("yj,xk,jkc->yxc", matrix(h), matrix(w), table, optimize=True)


def gelu(x):
    from math import erf
    return x * 0.5 * (1 + np.vectorize(erf, otypes=[np.float32])(x / np.sqrt(2)))


def forward(net, config, image):
    """`image`: [altura, largura, 3] em 0–1, com lados múltiplos do patch."""
    x = (image.astype(np.float32) - MEAN) / STD
    x = conv2d(x, net["patch.w"], net["patch.b"], stride=config["patch"])
    h, w, e = x.shape
    positions = net["pos"][:, 0, 0, :]
    x = x + resize_positions(positions[1:], config["grid"], h, w)
    x = np.concatenate([(net["cls"] + positions[0])[None], x.reshape(-1, e)])
    dense = lambda v, name: v @ net[name + ".w"][:, 0, 0, :].T + net[name + ".b"]

    def norm(v, name):
        v = v - v.mean(axis=1, keepdims=True)
        return v / np.sqrt((v * v).mean(axis=1, keepdims=True) + 1e-6) * net[name + ".w"] + net[name + ".b"]

    heads, taps = config["heads"], []
    for i in range(config["layers"]):
        y = norm(x, f"l{i}.n1")
        q, k, v = (dense(y, f"l{i}.{n}").reshape(len(x), heads, -1).transpose(1, 0, 2) for n in "qkv")
        score = q @ k.transpose(0, 2, 1) / np.sqrt(e // heads)
        score = np.exp(score - score.max(axis=2, keepdims=True))
        score /= score.sum(axis=2, keepdims=True)
        x = x + net[f"l{i}.s1"] * dense((score @ v).transpose(1, 0, 2).reshape(len(x), e), f"l{i}.o")
        x = x + net[f"l{i}.s2"] * dense(gelu(dense(norm(x, f"l{i}.n2"), f"l{i}.fc1")), f"l{i}.fc2")
        if i + 1 in config["taps"]:
            taps.append(norm(x, "norm")[1:].reshape(h, w, e))

    conv = lambda v, name, **kw: conv2d(v, net[name + ".w"], net.get(name + ".b"), **kw)
    features = []
    for i, tap in enumerate(taps):
        y = conv(tap, f"r{i}.p")
        if i < 2:
            y = conv_transpose(y, net[f"r{i}.r.w"], net[f"r{i}.r.b"])
        elif i == 3:
            y = conv(y, "r3.r", stride=2, pad=1)
        features.append(conv(y, f"n{i}", pad=1))

    relu = lambda v: np.maximum(v, 0)
    residual = lambda v, name: v + conv(relu(conv(relu(v), name + "1", pad=1)), name + "2", pad=1)
    y = None
    for i in range(4):
        feature = features[3 - i]
        y = feature if y is None else y + residual(feature, f"f{i}.1")
        y = residual(y, f"f{i}.2")
        size = features[2 - i].shape[:2] if i < 3 else (y.shape[0] * 2, y.shape[1] * 2)
        y = conv(resize(y, *size), f"f{i}.p")
    y = resize(conv(y, "h1", pad=1), h * config["patch"], w * config["patch"])
    return relu(conv(relu(conv(y, "h2", pad=1)), "h3"))[:, :, 0]


def compare(net, onnx, photos):
    import onnxruntime
    from PIL import Image
    session = onnxruntime.InferenceSession(onnx)
    side = BASE["grid"] * BASE["patch"]
    for photo in photos:
        image = Image.open(photo).convert("RGB").resize((side, side), Image.Resampling.BICUBIC)
        pixels = np.asarray(image, np.float32) / 255
        feed = ((pixels - MEAN) / STD).transpose(2, 0, 1)[None]
        expected = session.run(None, {session.get_inputs()[0].name: feed})[0][0]
        span = expected.max() - expected.min()
        for label, weights in (("fp32", net), ("int8", dequantized(net))):
            error = np.abs(forward(weights, BASE, pixels) - expected) / span
            print(f"{Path(photo).name} {label}: média {error.mean():.5f}, p99 {np.quantile(error, .99):.5f}, máx {error.max():.5f}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--weights", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--compare", type=Path, help="ONNX original, para medir a diferença")
    parser.add_argument("--photo", type=Path, nargs="*", default=[])
    parser.add_argument("--tiny", type=Path, help="pasta do modelo minúsculo usado nos testes")
    args = parser.parse_args()

    if args.tiny:
        net = convert(tiny_source(TINY), TINY)
        args.tiny.mkdir(parents=True, exist_ok=True)
        (args.tiny / "tiny.bin").write_bytes(serialize(net, TINY))
        h, w = 4 * TINY["patch"], 6 * TINY["patch"]
        y, x = np.mgrid[0:h, 0:w]
        # O teste refaz esta imagem com a mesma conta: rampas e um disco.
        disc = (x - 50) ** 2 + (y - 24) ** 2 < 200
        image = np.stack([x * 3, y * 4, np.where(disc, 230, 40)], axis=2).astype(np.float32) / 255
        depth = forward(dequantized(net), TINY, image)
        (args.tiny / "expected.bin").write_bytes(depth.astype("<f4").tobytes())
        print(f"✓ {args.tiny}: {h}×{w}, profundidade de {depth.min():.3f} a {depth.max():.3f}")
    if args.weights:
        manifest = json.loads(MANIFEST.read_text())
        known = next(m for m in manifest["models"] if m["id"] == MODEL_ID)["source"]
        digest = hashlib.sha256(args.weights.read_bytes()).hexdigest()
        if digest != known["sha256"]:
            raise SystemExit(f"✗ {args.weights}: SHA-256 {digest} difere do registrado em {MANIFEST.name}")
        net = convert(read_safetensors(args.weights), BASE)
        if args.compare:
            compare(net, args.compare, args.photo)
        if args.out:
            data = serialize(net, BASE)
            digest = hashlib.sha256(data).hexdigest()
            args.out.mkdir(parents=True, exist_ok=True)
            path = args.out / f"{MODEL_ID}.bin"
            path.write_bytes(data)
            print(f"✓ {path}: {len(data)} bytes, sha256 {digest}")


if __name__ == "__main__":
    main()
