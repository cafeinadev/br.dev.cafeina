/**
 * Gaussian Splatting em WebGL2 (#210): os dados moram numa textura de inteiros e um worker devolve
 * a ordem de trás para a frente a cada mudança de câmera. Só é baixado quando não há WebGPU.
 */
import type { SplatFrame } from './splat-camera';
import { COV_SCALE, type SplatCloud } from './splat-format';
import type { SplatEngine } from './splat-view';

const TEXTURE_WIDTH = 2048;

const VERTEX = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D cloud;
uniform mat4 view;
uniform vec4 lens; // focal, largura, altura e tamanho
layout(location = 0) in uint index;
out vec2 corner;
out vec4 color;

// unpackUnorm4x8 só existe no ES 3.1.
vec4 rgba(uint v) {
  return vec4(v & 255u, (v >> 8) & 255u, (v >> 16) & 255u, v >> 24) / 255.0;
}

void main() {
  vec2 quad = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  int at = int(index) * 2;
  ivec2 texel = ivec2(at % ${TEXTURE_WIDTH}, at / ${TEXTURE_WIDTH});
  uvec4 head = texelFetch(cloud, texel, 0);
  uvec4 tail = texelFetch(cloud, texel + ivec2(1, 0), 0);
  vec3 center = (view * vec4(uintBitsToFloat(head.xyz), 1.0)).xyz;
  float depth = -center.z;
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  if (depth < 0.05) return;

  vec2 a = unpackHalf2x16(tail.x);
  vec2 b = unpackHalf2x16(tail.y);
  vec2 c = unpackHalf2x16(tail.z);
  mat3 sigma = mat3(a.x, a.y, b.x, a.y, b.y, c.x, b.x, c.x, c.y);
  mat3 turn = mat3(view);
  float k = lens.x / depth;
  // Linhas do jacobiano da projeção, já no espaço do mundo.
  vec3 jx = transpose(turn) * vec3(k, 0.0, k * center.x / depth);
  vec3 jy = transpose(turn) * vec3(0.0, k, k * center.y / depth);
  float xx = dot(jx, sigma * jx) / ${COV_SCALE}.0 + 0.2;
  float xy = dot(jx, sigma * jy) / ${COV_SCALE}.0;
  float yy = dot(jy, sigma * jy) / ${COV_SCALE}.0 + 0.2;
  float middle = (xx + yy) * 0.5;
  float spread = length(vec2((xx - yy) * 0.5, xy));
  vec2 axis = abs(xy) > 1e-5 ? normalize(vec2(xy, middle + spread - xx))
    : (xx >= yy ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  vec2 reach = min(sqrt(8.0 * vec2(middle + spread, max(middle - spread, 0.1))), vec2(1024.0));
  vec2 offset = (axis * quad.x * reach.x + vec2(-axis.y, axis.x) * quad.y * reach.y) * lens.w;
  gl_Position = vec4((center.xy * k + offset) * 2.0 / lens.yz, 0.0, 1.0);
  corner = quad;
  color = rgba(head.w);
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 corner;
in vec4 color;
out vec4 pixel;
void main() {
  float r = dot(corner, corner);
  if (r > 1.0) discard;
  float alpha = color.a * exp(-4.0 * r);
  pixel = vec4(color.rgb * alpha, alpha);
}
`;

export async function createGlEngine(
  canvas: HTMLCanvasElement,
  cloud: SplatCloud,
): Promise<SplatEngine> {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false });
  if (!gl) throw new Error('este navegador não abriu WebGL2');
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(`shader recusado: ${gl.getProgramInfoLog(program) ?? 'sem detalhe'}`);
  gl.useProgram(program);

  const texels = cloud.count * 2;
  const rows = Math.ceil(texels / TEXTURE_WIDTH);
  if (rows > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error('captura grande demais');
  const padded = new Uint32Array(rows * TEXTURE_WIDTH * 4);
  padded.set(cloud.data);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32UI,
    TEXTURE_WIDTH,
    rows,
    0,
    gl.RGBA_INTEGER,
    gl.UNSIGNED_INT,
    padded,
  );

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, cloud.count * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  const viewAt = gl.getUniformLocation(program, 'view');
  const lensAt = gl.getUniformLocation(program, 'lens');

  const worker = new Worker(new URL('./splat-sort-worker.ts', import.meta.url), {
    type: 'module',
  });
  let fail!: (reason: string) => void;
  const lost = new Promise<string>((resolve) => (fail = resolve));
  canvas.addEventListener('webglcontextlost', () => fail('contexto WebGL2 perdido'));

  let latest: SplatFrame | null = null;
  let sorted: Float32Array | null = null;
  let sorting = false;
  let pending = new Float32Array(16);
  let opened: (() => void) | null = null;

  const paint = () => {
    if (!latest || !sorted) return;
    gl.viewport(0, 0, latest.width, latest.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniformMatrix4fv(viewAt, false, latest.view);
    gl.uniform4f(lensAt, latest.focal, latest.width, latest.height, latest.size);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cloud.count);
  };
  const sort = () => {
    // A ordem só depende da direção do olhar: aproximar não a refaz.
    const view = latest!.view;
    if (sorting || (sorted && [2, 6, 10].every((i) => sorted![i] === view[i]))) return;
    sorting = true;
    pending = view.slice();
    worker.postMessage({ view: pending });
  };
  worker.onmessage = ({ data }: MessageEvent<Uint32Array<ArrayBuffer>>) => {
    sorting = false;
    sorted = pending;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    // A câmera pode ter andado enquanto o worker ordenava.
    sort();
    requestAnimationFrame(paint);
    opened?.();
    opened = null;
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fail('o worker de ordenação falhou');
  };
  worker.postMessage({ positions: cloud.positions, radius: cloud.radius }, [
    cloud.positions.buffer,
  ]);

  return {
    backend: 'WebGL2',
    lost,
    async draw(frame) {
      latest = frame;
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
      }
      const first = !sorted;
      const wait = first && new Promise<void>((resolve) => (opened = resolve));
      sort();
      if (wait) await Promise.race([wait, lost.then((why) => Promise.reject(new Error(why)))]);
      paint();
    },
    destroy() {
      worker.terminate();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
