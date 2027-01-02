// Após gltfpack -cc: o primeiro buffer contém os WebP alinhados e depois a
// geometria meshopt. Mantemos a geometria bit a bit, incluindo os nomes dos nós.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

/** Cafeína Studio (CS14): um GLB por ambiente, sempre gerados juntos. */
export const studioModels = [
  'casca',
  'cidade',
  'cafe',
  'oficina',
  'desenvolvimento',
  'lounge',
  'mezanino',
].map((env) => `cafeina-studio-${env}.glb`);
export const atlasModels = ['estudio.glb', 'moveis.glb', 'predio.glb', ...studioModels];
const basisu = process.env.BASISU || 'basisu';
const align = (n) => Math.ceil(n / 4) * 4;

/** `fine` usa o ETC1S da fachada, mais preciso: no Cafeína Studio o atlas é a imagem final. */
export function packAtlas(input, work, options, { fine = false } = {}) {
  const version = execFileSync(basisu, ['-version'], { encoding: 'utf8' }).match(
    /System v([\d.]+)/,
  )?.[1];
  assert.equal(version, options.version, 'Versão do basisu diferente do lock');
  const start = 20 + input.readUInt32LE(12);
  const gltf = JSON.parse(input.subarray(20, start));
  assert.equal(input.readUInt32LE(start + 4), 0x004e4942);
  const bin = input.subarray(start + 8);
  // Os detalhes da fachada no atlas do prédio exigem mais precisão nos
  // níveis menores. O terreno cobre boa parte do fundo e usa UASTC.
  const facade = fine || gltf.images.some((image) => image.name === 'terreno');
  const etc = facade ? options.facade : options.etc1s;
  const parts = [];
  let oldSize = 0,
    newSize = 0;
  for (const [index, image] of gltf.images.entries()) {
    const view = gltf.bufferViews[index];
    assert.equal(image.bufferView, index);
    assert.equal(image.mimeType, 'image/webp');
    assert.equal(view.buffer, 0);
    assert.equal(view.byteOffset, oldSize);
    const source = join(work, 'atlas.webp');
    const png = join(work, 'atlas.png');
    const target = join(work, 'atlas.ktx2');
    writeFileSync(source, bin.subarray(oldSize, oldSize + view.byteLength));
    oldSize += align(view.byteLength);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, png]);
    const normal = /^normal/.test(image.name);
    const linear = normal || /^oclusao/.test(image.name);
    const encoder = normal || /^(luz-|terreno$)/.test(image.name) ? options.uastc : etc;
    execFileSync(basisu, [
      ...options.common,
      ...encoder,
      linear ? '-linear' : '-srgb',
      '-file',
      png,
      '-output_file',
      target,
    ]);
    const data = readFileSync(target);
    parts.push(data, Buffer.alloc(align(data.length) - data.length));
    image.mimeType = 'image/ktx2';
    view.byteOffset = newSize;
    view.byteLength = data.length;
    newSize += align(data.length);
  }
  for (const view of gltf.bufferViews.slice(gltf.images.length)) {
    const compressed = view.extensions?.EXT_meshopt_compression;
    assert.equal(compressed?.buffer, 0);
    assert.ok(compressed.byteOffset >= oldSize);
    compressed.byteOffset += newSize - oldSize;
  }
  for (const { extensions } of gltf.textures) {
    assert.ok(extensions.EXT_texture_webp);
    extensions.KHR_texture_basisu = extensions.EXT_texture_webp;
    delete extensions.EXT_texture_webp;
  }
  for (const names of [gltf.extensionsRequired, gltf.extensionsUsed]) {
    assert.ok(names.includes('EXT_texture_webp'));
    names[names.indexOf('EXT_texture_webp')] = 'KHR_texture_basisu';
  }
  const body = Buffer.concat([...parts, bin.subarray(oldSize)]);
  gltf.buffers[0].byteLength = body.length;
  const json = Buffer.from(JSON.stringify(gltf));
  const header = Buffer.from(input.subarray(0, 20));
  header.writeUInt32LE(28 + align(json.length) + body.length, 8);
  header.writeUInt32LE(align(json.length), 12);
  const chunk = Buffer.from(input.subarray(start, start + 8));
  chunk.writeUInt32LE(body.length);
  return Buffer.concat([
    header,
    json,
    Buffer.alloc(align(json.length) - json.length, 32),
    chunk,
    body,
  ]);
}
