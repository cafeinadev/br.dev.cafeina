import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

export const recipes = { estar: 'sala-virtual', escritorio: 'escritorio' };

export function dimensions(buf) {
  if (
    buf.length < 33 ||
    buf.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
    buf.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw Error('Esperado PNG');
  const w = buf.readUInt32BE(16),
    h = buf.readUInt32BE(20);
  if (!w || !h) throw Error('Dimensões inválidas');
  return w + '×' + h;
}

export async function execute(
  prompt,
  files,
  { server = 'http://127.0.0.1:8188', timeout = 90000, dry = false, request = fetch } = {},
) {
  const url = new URL(server);
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.protocol !== 'http:' ||
    url.username ||
    url.password
  )
    throw Error('Use HTTP local');
  const size = dimensions(files[1]);
  for (const id of Object.keys(files))
    if (dimensions(files[id]) !== size) throw Error('Dimensões diferentes');
  if (dry) return { size, inputs: Object.keys(files).length };
  const signal = AbortSignal.timeout(timeout);
  const call = async (path, options = {}) => {
    const response = await request(new URL(path, url.origin), {
      ...options,
      signal,
      redirect: 'error',
    });
    if (!response.ok) throw Error(path + ' HTTP ' + response.status);
    return response;
  };
  const graph = structuredClone(prompt),
    run = randomUUID();
  for (const [id, file] of Object.entries(files)) {
    const form = new FormData();
    const name = run + '-' + id + '.png';
    form.append('image', new Blob([file], { type: 'image/png' }), name);
    const uploaded = await (await call('/upload/image', { method: 'POST', body: form })).json();
    if (uploaded.name !== name) throw Error('Upload inesperado');
    graph[id].inputs.image = name;
  }
  const prefix = 'Cafeina/' + run;
  graph['7'].inputs.filename_prefix = prefix;
  const { prompt_id: id } = await (
    await call('/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: graph }),
    })
  ).json();
  if (!id) throw Error('Fila recusada');
  for (;;) {
    const job = (await (await call('/history/' + encodeURIComponent(id))).json())[id];
    if (!job) {
      await delay(250, null, { signal });
      continue;
    }
    if (job.status?.status_str !== 'success') throw Error('Falha de execução ' + id);
    const img = job.outputs?.['7']?.images?.[0];
    if (
      !img?.filename.startsWith(run + '_') ||
      img.subfolder !== 'Cafeina' ||
      img.type !== 'output'
    )
      throw Error('Saída ausente ou obsoleta');
    const data = Buffer.from(await (await call('/view?' + new URLSearchParams(img))).arrayBuffer());
    if (dimensions(data) !== size) throw Error('Saída desalinhada');
    return { id, data, size };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: v } = parseArgs({
    options: {
      scene: { type: 'string' },
      base: { type: 'string' },
      proposal: { type: 'string' },
      mask: { type: 'string' },
      out: { type: 'string' },
      server: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  });
  if (!Object.hasOwn(recipes, v.scene) || !v.base || !v.proposal || !v.mask || !v.out)
    throw Error(
      'Use --scene estar|escritorio --base PNG --proposal PNG --mask PNG --out pasta [--server URL] [--dry-run]',
    );
  const graph = JSON.parse(
    await readFile(resolve('creative/real-estate/comfyui', recipes[v.scene] + '-api.json'), 'utf8'),
  );
  const outputName = graph.prompt[2].inputs.image;
  if (!/^sala-(decorada|escritorio)\.png$/.test(outputName)) throw Error('Nome de saída inválido');
  const output = join(v.out, outputName);
  if (existsSync(output)) throw Error('Saída já existe. Escolha uma pasta nova.');
  for (const path of [v.base, v.proposal, v.mask])
    if (!/\.png$/i.test(path)) throw Error('Use entradas .png');
  const files = {
    1: await readFile(v.base),
    2: await readFile(v.proposal),
    3: await readFile(v.mask),
  };
  const { data, ...result } = await execute(graph.prompt, files, {
    server: v.server,
    dry: v['dry-run'],
  });
  if (data) {
    await mkdir(v.out, { recursive: true });
    await writeFile(output, data, { flag: 'wx' });
  }
  console.log(result);
}
