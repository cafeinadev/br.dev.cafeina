// Dois níveis de detalhe por nó e material sem luz, antes do gltfpack. O nível 1 usa os mesmos
// vértices e UV do nível 0, com menos triângulos: o atlas assado serve aos dois.
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

const pad = (buffer, fill = 0) =>
  Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4, fill)]);

export function readGlb(input) {
  const size = input.readUInt32LE(12);
  const gltf = JSON.parse(input.subarray(20, 20 + size));
  return { gltf, bin: input.subarray(28 + size, 28 + size + input.readUInt32LE(20 + size)) };
}

export function writeGlb(gltf, chunks) {
  const bin = Buffer.concat(chunks.map((chunk) => pad(chunk)));
  gltf.buffers = [{ byteLength: bin.length }];
  const json = pad(Buffer.from(JSON.stringify(gltf)), 32);
  const head = Buffer.alloc(20);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + bin.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  const mark = Buffer.alloc(8);
  mark.writeUInt32LE(bin.length);
  mark.write('BIN\0', 4);
  return Buffer.concat([head, json, mark, bin]);
}

const view = (gltf, bin, index, Type) => {
  const accessor = gltf.accessors[index];
  const source = gltf.bufferViews[accessor.bufferView];
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3 }[accessor.type];
  const at = (source.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const bytes = bin.subarray(at, at + accessor.count * width * Type.BYTES_PER_ELEMENT);
  return new Type(new Uint8Array(bytes).buffer);
};

/**
 * Cada nó com malha vira um grupo com o nome original e dois filhos, <nome>-LOD0 e <nome>-LOD1.
 * @param {Buffer} input GLB bruto do Blender, com um primitivo por malha
 * @param {{ratio: number, error: number, minimum: number}} options fração de triângulos, erro
 *   máximo relativo ao tamanho da malha e mínimo de triângulos para valer um segundo nível
 */
export async function addLods(input, { ratio, error, minimum }) {
  await MeshoptSimplifier.ready;
  const { gltf, bin } = readGlb(input);
  const chunks = [pad(bin)];
  let offset = chunks[0].length;
  const report = [];
  for (const material of gltf.materials) {
    // Três lê isto como MeshBasicMaterial, e o gltfpack descarta as normais.
    material.extensions = { ...material.extensions, KHR_materials_unlit: {} };
  }
  gltf.extensionsUsed = [...new Set([...(gltf.extensionsUsed ?? []), 'KHR_materials_unlit'])];
  for (const node of [...gltf.nodes]) {
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    if (mesh.primitives.length !== 1) throw new Error(`${node.name}: esperado um material por nó`);
    const [primitive] = mesh.primitives;
    const source = gltf.accessors[primitive.indices];
    const indices = new Uint32Array(
      view(gltf, bin, primitive.indices, source.componentType === 5125 ? Uint32Array : Uint16Array),
    );
    const triangles = indices.length / 3;
    if (triangles < minimum) {
      report.push({ node: node.name, lod0: triangles });
      continue;
    }
    const positions = view(gltf, bin, primitive.attributes.POSITION, Float32Array);
    const uv = view(gltf, bin, primitive.attributes.TEXCOORD_0, Float32Array);
    const target = Math.floor((triangles * ratio) / 1) * 3;
    const [lower] = MeshoptSimplifier.simplifyWithAttributes(
      indices,
      positions,
      3,
      uv,
      2,
      [0.5, 0.5],
      null,
      target,
      error,
      ['Prune'],
    );
    const data = pad(Buffer.from(lower.buffer, lower.byteOffset, lower.byteLength));
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: lower.byteLength,
      target: 34963,
    });
    gltf.accessors.push({
      bufferView: gltf.bufferViews.length - 1,
      componentType: 5125,
      count: lower.length,
      type: 'SCALAR',
    });
    chunks.push(data);
    offset += data.length;
    gltf.meshes.push({
      name: `${node.name}-LOD1`,
      primitives: [{ ...primitive, indices: gltf.accessors.length - 1 }],
    });
    gltf.nodes.push(
      { name: `${node.name}-LOD0`, mesh: node.mesh },
      { name: `${node.name}-LOD1`, mesh: gltf.meshes.length - 1 },
    );
    node.children = [...(node.children ?? []), gltf.nodes.length - 2, gltf.nodes.length - 1];
    delete node.mesh;
    report.push({ node: node.name, lod0: triangles, lod1: lower.length / 3 });
  }
  return { glb: writeGlb(gltf, chunks), report };
}
