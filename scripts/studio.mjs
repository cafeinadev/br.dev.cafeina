// CS15 · montagem offline. A validação também roda na CI sem instalar Blender.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const studio = join(root, 'creative/3d/cafeina-studio');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const lock = read(join(root, 'scripts/pipelines.lock.json'));
const schema = read(join(studio, 'receitas/schema.json'));
const presets = read(join(studio, 'presets.json'));
const blueprint = read(join(root, 'creative/3d/blueprint.json')).cafeinaStudio.cameras;
// A, B e C seguem iguais ao piloto. Os presets de CS11 acrescentam foco e abertura da lente.
const cameras = { ...blueprint };
for (const [id, preset] of Object.entries(presets.cameras))
  cameras[id] = preset.blueprint ? blueprint[preset.blueprint] : preset;

// O esquema contém apenas campos planos, listas de IDs e o par de dimensões.
function field(key, value, rule) {
  if (rule.enum) assert(rule.enum.includes(value), key + ' desconhecido: ' + JSON.stringify(value));
  else if ('const' in rule) assert.equal(value, rule.const, key + ' deve ser ' + rule.const);
  else if (rule.type === 'boolean')
    assert.equal(typeof value, 'boolean', key + ' deve ser booleano');
  else if (rule.type === 'integer')
    assert(
      Number.isInteger(value) && value >= rule.minimum && value <= rule.maximum,
      key + ' fora do intervalo',
    );
  else {
    assert(rule.type === 'array' && Array.isArray(value), key + ' deve ser uma lista');
    if (rule.uniqueItems)
      assert(new Set(value).size === value.length, key + ' contém IDs repetidos');
    if (rule.contains)
      assert(value.includes(rule.contains.const), key + ' exige ' + rule.contains.const);
    if (rule.minItems)
      assert(
        value.length >= rule.minItems && value.length <= rule.maxItems,
        key + ' exige largura e altura',
      );
    for (const item of value) field(key, item, rule.items);
  }
}

function extension(ids, file, group, script) {
  if (!ids.length) return;
  const path = join(studio, file);
  assert(
    existsSync(path) && existsSync(join(root, 'scripts/blender', script + '.py')),
    'Extensão ausente para ' + ids.join(', ') + ': ' + file,
  );
  const catalog = read(path)[group];
  for (const id of ids) assert(Object.hasOwn(catalog, id), id + ' ausente em ' + file);
}

export function validate(recipe) {
  assert(recipe && typeof recipe === 'object' && !Array.isArray(recipe), 'Esperada receita JSON');
  for (const key of Object.keys(recipe))
    assert(Object.hasOwn(schema.properties, key), 'Campo desconhecido: ' + key);
  for (const key of schema.required) {
    assert(Object.hasOwn(recipe, key), 'Campo obrigatório: ' + key);
  }
  for (const [key, value] of Object.entries(recipe)) field(key, value, schema.properties[key]);
  const {
    camera,
    formato,
    resolucao: [w, h],
    ambientes,
    objetos,
    personagens,
    pose,
    natal,
    clima,
    chuva = 'nenhuma',
    acabamento = 'nenhum',
    passes,
  } = recipe;
  assert(
    recipe.versao !== '0.6' ||
      (Object.hasOwn(blueprint, camera) && clima === presets.referencia && chuva === 'nenhuma'),
    'Câmeras, horários e chuva de CS11 exigem a versão 0.7 da receita',
  );
  assert(
    recipe.versao === '0.8' || (acabamento === 'nenhum' && !passes.includes('Objeto')),
    'Acabamento e máscara de objeto de CS12 exigem a versão 0.8 da receita',
  );
  const [x, y] = formato.split(':').map(Number);
  assert(
    cameras[camera]?.formato === formato && w * y === h * x,
    'Formato e resolução incompatíveis com a câmera ' + camera,
  );
  const cafe = ambientes.includes('cafe');
  assert(
    cafe === objetos.includes('CS06.bancada') && (cafe || !(objetos.length + personagens.length)),
    'Objetos e personagens exigem café com CS06.bancada',
  );
  assert(
    !objetos.includes('CS06.koar') || objetos.includes('CS06.jarra'),
    'CS06.koar exige CS06.jarra',
  );
  const rooms = ambientes.filter((id) => !['cafe', 'robotica'].includes(id));
  const cast = personagens.filter((id) => ['barista', 'xicrinha'].includes(id));
  assert(cast.length || (!natal && pose === 'repouso'), 'Pose ou adereço exige personagem CS10');
  assert(
    !cast.length || !personagens.includes('cafe.barista'),
    'Remova o marcador cafe.barista para usar CS10',
  );
  assert(!cast.length || objetos.includes('CS06.caneca'), 'CS10 exige a âncora CS06.caneca');
  extension(rooms, 'ambientes.json', 'ambientes', 'studio_rooms');
  extension(cast, 'cs10/catalogo.json', 'personagens', 'studio_characters');
  return { rooms, cast };
}

function run(bin, args) {
  const r = spawnSync(bin, args, { cwd: root, stdio: 'inherit' });
  if (r.error) throw r.error;
  assert(r.status === 0, bin + ' falhou (' + (r.signal ?? r.status) + ')');
}

function output(path) {
  const dir = resolve(path);
  let parent = dir;
  while (!existsSync(parent)) parent = dirname(parent);
  const dest = resolve(realpathSync(parent), relative(parent, dir));
  assert(
    relative(realpathSync(root), dest).startsWith('..' + sep),
    'Escolha uma pasta fora do repositório',
  );
  mkdirSync(dest, { recursive: true });
  assert(readdirSync(dest).length === 0, 'A pasta de saída deve estar vazia');
  return dest;
}

function main() {
  const {
    positionals: [action, file, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      dispositivo: { type: 'string', default: 'CPU' },
      validar: { type: 'boolean' },
    },
  });
  assert(
    ['build', 'render', 'export'].includes(action) && file && !extra.length,
    'Uso: npm run studio:build|render|export -- receita.json --out pasta [--dispositivo CPU|METAL] [--validar]',
  );
  const recipe = read(file);
  const selection = validate(recipe);
  assert(['CPU', 'METAL'].includes(values.dispositivo), 'Dispositivo inválido');
  // Antes de --validar: a receita precisa valer para a ação pedida, não só para o esquema.
  assert(
    action !== 'export' || (recipe.acabamento ?? 'nenhum') === 'nenhum',
    'O acabamento usa materiais procedurais, que não vão para o GLB. Exporte com acabamento nenhum',
  );
  if (values.validar) {
    console.log('Receita válida.');
    return;
  }
  assert(values.out, 'Informe --out pasta');
  const tools = { node: process.version };
  if (action === 'export') {
    tools.gltfpack = read(join(root, 'node_modules/gltfpack/package.json')).version;
    assert.equal(
      tools.gltfpack,
      lock.tools.gltfpack.version,
      'Execute npm ci para usar o gltfpack do lock',
    );
  }
  const out = output(values.out);
  const save = (name, data) =>
    writeFileSync(join(out, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  save('receita.json', recipe);
  const job = { action, ...selection, device: values.dispositivo, tools };
  save('tarefa.json', job);
  run(process.env.BLENDER || 'blender', [
    '-b',
    '--factory-startup',
    '--disable-autoexec',
    '--python-exit-code',
    '1',
    '--python',
    join(root, 'scripts/blender/studio_recipe.py'),
    '--',
    out,
  ]);
  const report = read(join(out, 'cena.json'));
  if (action === 'export') {
    const temp = join(out, 'referencia.glb');
    const options = ['-cc', '-kn', '-km', '-noq'];
    if (recipe.perfil === 'Web') options.push('-si', '0.5');
    run(join(root, 'node_modules/.bin/gltfpack'), [
      '-i',
      temp,
      '-o',
      join(out, 'cena.glb'),
      ...options,
    ]);
    report.gltfpack = options;
    report.tolerancia = lock.tolerance.glb;
    unlinkSync(temp);
  }
  const files = readdirSync(out).sort();
  const hashes = Object.fromEntries(files.map((name) => [name, hash(join(out, name))]));
  save('manifesto.json', { ...job, ...report, recipe, hashes });
  console.log('Concluído em ' + out);
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error('Studio: ' + e.message);
    process.exitCode = 1;
  }
}
