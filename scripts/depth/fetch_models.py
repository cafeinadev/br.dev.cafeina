"""Baixa e confere os modelos do pipeline de profundidade fora do repositório (#120).

Lê scripts/depth/sources.json (revisão, SHA-256 e licença de cada arquivo) e grava em
inputs/models (ou --out), que é ignorado pelo Git. Nenhum peso entra no repositório.

Uso:
  .venv-depth/bin/python scripts/depth/fetch_models.py [--out inputs/models] [--only onnx|ids]
  .venv-depth/bin/python scripts/depth/fetch_models.py --check

--onnx-only baixa só os ONNX (Depth Anything, SAM 2.1, BiRefNet, LaMa). O Marigold baixa
configs, tokenizer e os pesos fp32 registrados arquivo a arquivo para o cache do
huggingface_hub (respeita HF_HOME); passe --cache-dir para escolher outro.
"""
import argparse
import concurrent.futures
import hashlib
import json
import os
import sys
import time
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SOURCES = os.path.join(ROOT, 'scripts', 'depth', 'sources.json')
CHUNK_BYTES = 4 * 1024 * 1024
WORKERS = 16
RETRIES = 6
# Configs, tokenizer e índice do diffusers: fixados pela revisão do repositório. O download é
# feito arquivo a arquivo (sem listar a árvore da API, que limita taxa sem token).
MARIGOLD_CONFIG_FILES = (
    'model_index.json',
    'scheduler/scheduler_config.json',
    'unet/config.json',
    'vae/config.json',
    'text_encoder/config.json',
    'tokenizer/merges.txt',
    'tokenizer/special_tokens_map.json',
    'tokenizer/tokenizer_config.json',
    'tokenizer/vocab.json',
)


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def check_file(path, size, sha256):
    return (
        os.path.isfile(path)
        and os.path.getsize(path) == size
        and sha256_file(path) == sha256
    )


def download(url, dest, size, sha256):
    if check_file(dest, size, sha256):
        print(f'ok    {os.path.relpath(dest, ROOT)}', flush=True)
        return False
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    partial = dest + '.part'
    print(f'baixa {url}', flush=True)
    request = urllib.request.Request(url, headers={'User-Agent': 'cafeina-dev-provenance/1'})
    with urllib.request.urlopen(request) as response, open(partial, 'wb') as handle:
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            handle.write(chunk)
    if os.path.getsize(partial) != size or sha256_file(partial) != sha256:
        os.remove(partial)
        raise SystemExit(f'Arquivo baixado não confere com sources.json: {dest}')
    os.replace(partial, dest)
    print(f'ok    {os.path.relpath(dest, ROOT)}', flush=True)
    return True


def fetch_range(url, start, end):
    request = urllib.request.Request(
        url,
        headers={
            'User-Agent': 'cafeina-dev-provenance/1',
            'Range': f'bytes={start}-{end}',
        },
    )
    with urllib.request.urlopen(request, timeout=180) as response:
        data = response.read()
    expected = end - start + 1
    if len(data) != expected:
        raise OSError(f'intervalo incompleto: {len(data)} != {expected} bytes')
    return data


def download_parallel(url, partial, size, sha256):
    """Baixa em intervalos HTTP paralelos: o CDN do Hugging Face limita cada conexão."""
    print(f'baixa {url} ({size / 1e9:.2f} GB, {WORKERS} conexões)', flush=True)
    os.makedirs(os.path.dirname(partial), exist_ok=True)
    fd = os.open(partial, os.O_RDWR | os.O_CREAT | os.O_TRUNC, 0o644)
    try:
        os.ftruncate(fd, size)
        ranges = [
            (start, min(start + CHUNK_BYTES, size) - 1)
            for start in range(0, size, CHUNK_BYTES)
        ]

        def fetch(bounds):
            start, end = bounds
            last_error = None
            for attempt in range(RETRIES):
                try:
                    data = fetch_range(url, start, end)
                    os.pwrite(fd, data, start)
                    return len(data)
                except Exception as error:  # noqa: BLE001
                    last_error = error
                    time.sleep(min(2**attempt, 20))
            raise SystemExit(f'Falha ao baixar {url} ({start}-{end}): {last_error}')

        done = 0
        next_report = size // 10
        with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
            futures = [pool.submit(fetch, bounds) for bounds in ranges]
            for future in concurrent.futures.as_completed(futures):
                done += future.result()
                if done >= next_report:
                    print(f'      {done / 1e9:.2f}/{size / 1e9:.2f} GB', flush=True)
                    next_report = done + max(size // 10, 1)
    finally:
        os.close(fd)
    if os.path.getsize(partial) != size or sha256_file(partial) != sha256:
        os.remove(partial)
        raise SystemExit(f'Arquivo baixado não confere com sources.json: {partial}')


def hub_cache(cache_dir):
    if cache_dir:
        return os.path.abspath(cache_dir)
    from huggingface_hub import constants

    return constants.HF_HUB_CACHE


def repo_cache(repo, cache_dir):
    return os.path.join(hub_cache(cache_dir), 'models--' + repo.replace('/', '--'))


def link_snapshot(repo, revision, path, blob, cache_dir):
    snapshot = os.path.join(repo_cache(repo, cache_dir), 'snapshots', revision, path)
    os.makedirs(os.path.dirname(snapshot), exist_ok=True)
    if os.path.lexists(snapshot):
        if os.path.isfile(snapshot) and os.path.samefile(snapshot, blob):
            return
        os.unlink(snapshot)
    os.symlink(os.path.relpath(blob, os.path.dirname(snapshot)), snapshot)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', default=os.path.join(ROOT, 'inputs', 'models'))
    parser.add_argument('--only', help='ids separados por vírgula (ex.: lama,birefnet) ou onnx')
    parser.add_argument('--onnx-only', action='store_true')
    parser.add_argument('--check', action='store_true', help='só confere os arquivos já baixados')
    parser.add_argument('--cache-dir', help='cache do huggingface_hub (padrão: HF_HOME)')
    args = parser.parse_args()
    out = os.path.abspath(args.out)
    with open(SOURCES, encoding='utf-8') as handle:
        sources = json.load(handle)
    selected = None
    if args.only:
        selected = {item.strip() for item in args.only.split(',') if item.strip()}
    missing = 0
    downloaded = 0
    verified_blobs = {}

    for model in sources['models']:
        if selected is not None and 'onnx' not in selected and model['id'] not in selected:
            continue
        local_files = [item for item in model['files'] if item.get('localPath')]
        if local_files:
            for item in local_files:
                dest = os.path.join(out, item['localPath'])
                if args.check:
                    if not check_file(dest, item['bytes'], item['sha256']):
                        print(f'falta {item["localPath"]}', flush=True)
                        missing += 1
                    continue
                url = (
                    f'https://huggingface.co/{model["repo"]}/resolve/'
                    f'{model["revision"]}/{item["path"]}'
                )
                downloaded += download(url, dest, item['bytes'], item['sha256'])
            continue
        if args.onnx_only or (selected is not None and 'onnx' in selected):
            continue
        try:
            from huggingface_hub import hf_hub_download, try_to_load_from_cache
        except ImportError:
            print(
                f'{model["id"]}: use .venv-depth/bin/python (huggingface_hub) ou --onnx-only',
                file=sys.stderr,
            )
            sys.exit(2)

        if args.check:
            # Com --check, procura no cache sem baixar.
            for path in MARIGOLD_CONFIG_FILES:
                cached = try_to_load_from_cache(
                    model['repo'],
                    path,
                    revision=model['revision'],
                    cache_dir=args.cache_dir,
                )
                if not isinstance(cached, str) or not os.path.isfile(cached):
                    print(f'falta {model["id"]}/{path}', flush=True)
                    missing += 1
            for item in model['files']:
                cached = try_to_load_from_cache(
                    model['repo'],
                    item['path'],
                    revision=model['revision'],
                    cache_dir=args.cache_dir,
                )
                if not isinstance(cached, str) or not check_file(
                    cached, item['bytes'], item['sha256']
                ):
                    print(f'falta {model["id"]}/{item["path"]}', flush=True)
                    missing += 1
            continue
        # Só as configs, o tokenizer e os pesos fp32 registrados em sources.json: o repositório
        # também publica variantes fp16/bin que o pipeline não usa e dobrariam o download.
        for path in MARIGOLD_CONFIG_FILES:
            cached = None
            for attempt in range(RETRIES):
                try:
                    cached = hf_hub_download(
                        model['repo'],
                        path,
                        revision=model['revision'],
                        cache_dir=args.cache_dir,
                    )
                    break
                except Exception as error:  # noqa: BLE001
                    if attempt == RETRIES - 1:
                        raise SystemExit(f'Falha ao baixar {model["id"]}/{path}: {error}')
                    time.sleep(min(2**attempt, 20))
            if not isinstance(cached, str) or not os.path.isfile(cached):
                raise SystemExit(f'Arquivo do Marigold ausente após baixar: {model["id"]}/{path}')
        for item in model['files']:
            cached = try_to_load_from_cache(
                model['repo'],
                item['path'],
                revision=model['revision'],
                cache_dir=args.cache_dir,
            )
            if isinstance(cached, str) and check_file(cached, item['bytes'], item['sha256']):
                print(f'ok    {model["id"]}/{item["path"]}', flush=True)
                continue
            blob = os.path.join(repo_cache(model['repo'], args.cache_dir), 'blobs', item['sha256'])
            if not check_file(blob, item['bytes'], item['sha256']):
                os.makedirs(os.path.dirname(blob), exist_ok=True)
                source = verified_blobs.get(item['sha256'])
                if source and check_file(source, item['bytes'], item['sha256']):
                    try:
                        os.link(source, blob)
                    except OSError:
                        import shutil

                        shutil.copyfile(source, blob)
                    print(f'ok    {model["id"]}/{item["path"]} (blob reaproveitado)', flush=True)
                else:
                    url = (
                        f'https://huggingface.co/{model["repo"]}/resolve/'
                        f'{model["revision"]}/{item["path"]}'
                    )
                    download_parallel(url, blob + '.incomplete', item['bytes'], item['sha256'])
                    os.replace(blob + '.incomplete', blob)
                    downloaded += 1
            verified_blobs[item['sha256']] = blob
            link_snapshot(model['repo'], model['revision'], item['path'], blob, args.cache_dir)
            cached = try_to_load_from_cache(
                model['repo'],
                item['path'],
                revision=model['revision'],
                cache_dir=args.cache_dir,
            )
            if not isinstance(cached, str) or not check_file(
                cached, item['bytes'], item['sha256']
            ):
                raise SystemExit(f'Peso do Marigold não confere: {model["id"]}/{item["path"]}')
            print(f'ok    {model["id"]}/{item["path"]}', flush=True)
        print(f'ok    {model["id"]} @ {model["revision"][:12]}', flush=True)
        downloaded += 1

    if args.check:
        print(f'{missing} arquivo(s) ausente(s)', flush=True)
        sys.exit(1 if missing else 0)
    print(f'Concluído: {downloaded} download(s), modelos em {os.path.relpath(out, ROOT)}', flush=True)


if __name__ == '__main__':
    main()
