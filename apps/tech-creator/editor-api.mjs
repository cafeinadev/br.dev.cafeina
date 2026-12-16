import { execFile } from 'node:child_process';
import {
  closeSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import { validateCard, validatePublication } from './content-model.ts';

const run = promisify(execFile);
const root = realpathSync(import.meta.dirname);
const route = /^\/__editor\/([a-z0-9-]+\/(publication|cards\/[a-z0-9-]+)\.json)$/;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function checkOrigin(request) {
  const { host, origin, 'sec-fetch-site': site } = request.headers;
  const protocol = request.socket.encrypted ? 'https' : 'http';
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
  if (
    !local ||
    !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
    (site && site !== 'same-origin') ||
    ((origin || request.method === 'PUT') && origin !== `${protocol}://${host}`)
  ) {
    fail(403, 'Abra o editor no servidor local.');
  }
}

async function readChanges(request) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    fail(415, 'Envie os dados em JSON.');
  }
  let body = '';
  request.setEncoding('utf8');
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 256 * 1024) fail(413, 'Alteração muito grande.');
  }
  try {
    return JSON.parse(body);
  } catch {
    fail(400, 'JSON inválido.');
  }
}

function save(file, changes, publication) {
  if (!changes?.original || !changes.value) fail(400, 'Envie a versão original e a nova versão.');
  const { original, value } = changes;
  try {
    if (publication) validatePublication(value);
    else validateCard(value);
  } catch (error) {
    fail(400, error.message);
  }

  // A criação exclusiva serializa a comparação e a troca até entre dois servidores locais.
  const lock = file + '.lock';
  const descriptor = openSync(lock, 'wx');
  try {
    const current = JSON.parse(readFileSync(file, 'utf8'));
    if (!isDeepStrictEqual(current, original)) {
      fail(409, 'O arquivo mudou no disco. Recarregue antes de salvar.');
    }
    if (publication && !isDeepStrictEqual(current.order, value.order)) {
      fail(400, 'Edite a ordem dos cards no arquivo da publicação.');
    }
    writeFileSync(descriptor, JSON.stringify(value, null, 2) + '\n');
    renameSync(lock, file);
  } catch (error) {
    rmSync(lock, { force: true });
    throw error;
  } finally {
    closeSync(descriptor);
  }
  return { ok: true };
}

async function history(path) {
  const { stdout } = await run(
    'git',
    ['log', '-8', '--diff-filter=AM', '--format=%H%x00%s', '--', path],
    { cwd: root },
  );
  const commits = stdout.split('\n').filter(Boolean);
  const versions = await Promise.all(
    commits.map(async (commit) => {
      const [hash, subject] = commit.split('\0');
      const { stdout: json } = await run('git', ['show', `${hash}:./${path}`], { cwd: root });
      return { hash, subject, value: JSON.parse(json) };
    }),
  );
  return { versions };
}

async function handleRequest(request) {
  checkOrigin(request);
  const match = route.exec(request.url);
  if (!match) fail(404, 'Arquivo desconhecido.');
  if (request.method !== 'GET' && request.method !== 'PUT') fail(405, 'Método indisponível.');
  const changes = request.method === 'PUT' ? await readChanges(request) : null;
  const path = `content/${match[1]}`;
  const file = resolve(root, path);
  if (realpathSync(file) !== file || !lstatSync(file).isFile()) fail(404, 'Arquivo desconhecido.');
  if (request.method === 'GET') return history(path);
  return save(file, changes, match[2] === 'publication');
}

export function editorApi() {
  return {
    name: 'tech-creator-editor',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (!request.url.startsWith('/__editor/')) return next();
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.setHeader('Cache-Control', 'no-store');
        try {
          response.end(JSON.stringify(await handleRequest(request)));
        } catch (error) {
          if (error.code === 'ENOENT') {
            error = { status: 404, message: 'Arquivo desconhecido.' };
          } else if (error.code === 'EEXIST') {
            error = { status: 409, message: 'Outra edição está em andamento. Tente de novo.' };
          }
          response.statusCode = error.status ?? 500;
          response.end(
            JSON.stringify({ error: error.status ? error.message : 'Falha no editor local.' }),
          );
        }
      });
    },
  };
}
