export type SpatialSceneId = 'rings' | 'lamp';
export type SpatialMaterialId = 'metal' | 'matte' | 'glass';
export type SpatialLightingId = 'amber' | 'cool-rim' | 'backlight';
export type SpatialShadingId = 'shaded' | 'wireframe' | 'normals';

export interface SpatialRenderParams {
  scene: SpatialSceneId;
  yawDeg: number;
  pitchDeg: number;
  focal: number;
  lightX: number;
  material: SpatialMaterialId;
  lighting?: SpatialLightingId;
  shading?: SpatialShadingId;
}

export interface SpatialWebGLRenderer {
  readonly mode: 'webgl2' | 'webgl';
  render(params: SpatialRenderParams): void;
  resize(width: number, height: number): void;
  isContextLost(): boolean;
  dispose(): void;
}

interface MeshBuffers {
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  wireIbo: WebGLBuffer;
  indexCount: number;
  wireCount: number;
}

interface MeshPart {
  mesh: MeshBuffers;
  baseColor: [number, number, number];
  emissive: [number, number, number];
  rimColor: [number, number, number];
  specStrength: number;
  shininess: number;
  fresnelStrength: number;
  alpha: number;
  transparent: boolean;
}

const VERTEX_SHADER = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;

  uniform mat4 uProjection;
  uniform mat4 uModelView;
  uniform mat3 uNormalMatrix;

  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vec4 viewPosition = uModelView * vec4(aPosition, 1.0);
    vViewPos = viewPosition.xyz;
    vNormal = normalize(uNormalMatrix * aNormal);
    gl_Position = uProjection * viewPosition;
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;

  varying vec3 vNormal;
  varying vec3 vViewPos;

  uniform vec3 uLightDir;
  uniform vec3 uBaseColor;
  uniform vec3 uEmissive;
  uniform vec3 uRimColor;
  uniform vec3 uKeyColor;
  uniform float uSpecStrength;
  uniform float uShininess;
  uniform float uFresnelStrength;
  uniform float uAlpha;
  uniform int uShadingMode;

  void main() {
    vec3 normal = normalize(vNormal);
    if (!gl_FrontFacing) {
      normal = -normal;
    }

    if (uShadingMode == 2) {
      gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
      return;
    }
    if (uShadingMode == 1) {
      gl_FragColor = vec4(0.992, 0.855, 0.051, 1.0);
      return;
    }
    if (uShadingMode == 3) {
      gl_FragColor = vec4(0.08, 0.09, 0.06, 1.0);
      return;
    }

    vec3 viewDir = normalize(-vViewPos);
    vec3 lightDir = normalize(uLightDir);
    vec3 fillDir = normalize(vec3(-lightDir.x * 0.6, -0.35, 0.5));
    vec3 halfVec = normalize(lightDir + viewDir);

    float ndotl = max(dot(normal, lightDir), 0.0);
    float fill = max(dot(normal, fillDir), 0.0) * 0.24;
    float ambient = 0.22;

    float spec = pow(max(dot(normal, halfVec), 0.0), uShininess) * uSpecStrength;
    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.6) * uFresnelStrength;

    vec3 lit = uBaseColor * (ambient + ndotl * 0.86 + fill);
    vec3 color = lit * uKeyColor + uEmissive + uKeyColor * spec + uRimColor * fresnel;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), uAlpha);
  }
`;

const BACKDROP_VERTEX_SHADER = `
  attribute vec2 aPosition;
  varying vec2 vUv;

  void main() {
    vUv = aPosition * 0.5 + 0.5;
    gl_Position = vec4(aPosition, 0.999, 1.0);
  }
`;

const BACKDROP_FRAGMENT_SHADER = `
  precision mediump float;

  varying vec2 vUv;
  uniform vec2 uHaloCenter;
  uniform vec3 uHaloColor;
  uniform vec3 uDeepColor;

  void main() {
    vec2 delta = (vUv - uHaloCenter) * vec2(1.45, 1.0);
    float glow = exp(-dot(delta, delta) * 3.4);
    vec3 color = mix(uDeepColor, uHaloColor, glow);
    gl_FragColor = vec4(color, 1.0);
  }
`;

type RawMeshData = {
  vertices: Float32Array;
  indices: Uint16Array;
};

function createProgram(
  gl: WebGLRenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram | null {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const vs = compile(gl.VERTEX_SHADER, vertexSource);
  const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  return program;
}

function rotatePoint(
  x: number,
  y: number,
  z: number,
  pitch: number,
  yaw: number,
): [number, number, number] {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);

  const ry = y * cp - z * sp;
  const rz = y * sp + z * cp;
  return [x * cy + rz * sy, ry, -x * sy + rz * cy];
}

function buildTorusRaw(
  majorRadius: number,
  minorRadius: number,
  tiltX: number,
  tiltY: number,
  majorSegments = 48,
  minorSegments = 20,
): RawMeshData {
  const vertexCount = (majorSegments + 1) * (minorSegments + 1);
  const vertices = new Float32Array(vertexCount * 6);
  const indices = new Uint16Array(majorSegments * minorSegments * 6);

  let vOffset = 0;
  for (let i = 0; i <= majorSegments; i++) {
    const u = (i / majorSegments) * Math.PI * 2;
    const cu = Math.cos(u);
    const su = Math.sin(u);

    for (let j = 0; j <= minorSegments; j++) {
      const v = (j / minorSegments) * Math.PI * 2;
      const cv = Math.cos(v);
      const sv = Math.sin(v);

      const radial = majorRadius + minorRadius * cv;
      const px = radial * cu;
      const py = minorRadius * sv;
      const pz = radial * su;

      const nx = cv * cu;
      const ny = sv;
      const nz = cv * su;

      const [rx, ry, rz] = rotatePoint(px, py, pz, tiltX, tiltY);
      const [rnx, rny, rnz] = rotatePoint(nx, ny, nz, tiltX, tiltY);

      vertices[vOffset++] = rx;
      vertices[vOffset++] = ry;
      vertices[vOffset++] = rz;
      vertices[vOffset++] = rnx;
      vertices[vOffset++] = rny;
      vertices[vOffset++] = rnz;
    }
  }

  let iOffset = 0;
  const stride = minorSegments + 1;
  for (let i = 0; i < majorSegments; i++) {
    for (let j = 0; j < minorSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);

      indices[iOffset++] = a;
      indices[iOffset++] = d;
      indices[iOffset++] = b;
      indices[iOffset++] = b;
      indices[iOffset++] = d;
      indices[iOffset++] = c;
    }
  }

  return { vertices, indices };
}

function buildLatheRaw(profile: Array<[number, number]>, segments = 44): RawMeshData {
  const rings = profile.length;
  const vertices = new Float32Array(rings * (segments + 1) * 6);
  const indices = new Uint16Array((rings - 1) * segments * 6);

  // Analytical 2D profile normals rotated around the Y axis
  const profileNormals: Array<[number, number]> = profile.map((_, idx) => {
    const prev = profile[Math.max(0, idx - 1)];
    const next = profile[Math.min(rings - 1, idx + 1)];
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dr, dy) || 1;
    // As profile rises (+dy), outward normal points (+dy, -dr)
    return [dy / len, -dr / len];
  });

  let vOffset = 0;
  for (let r = 0; r < rings; r++) {
    const [radius, y] = profile[r];
    const [nr, ny] = profileNormals[r];

    for (let s = 0; s <= segments; s++) {
      const theta = (s / segments) * Math.PI * 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      vertices[vOffset++] = radius * ct;
      vertices[vOffset++] = y;
      vertices[vOffset++] = radius * st;

      if (radius < 1e-4) {
        vertices[vOffset++] = 0;
        vertices[vOffset++] = ny >= 0 ? 1 : -1;
        vertices[vOffset++] = 0;
      } else {
        vertices[vOffset++] = nr * ct;
        vertices[vOffset++] = ny;
        vertices[vOffset++] = nr * st;
      }
    }
  }

  let iOffset = 0;
  const stride = segments + 1;
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * stride + s;
      const b = (r + 1) * stride + s;
      const c = (r + 1) * stride + (s + 1);
      const d = r * stride + (s + 1);

      indices[iOffset++] = a;
      indices[iOffset++] = b;
      indices[iOffset++] = d;
      indices[iOffset++] = b;
      indices[iOffset++] = c;
      indices[iOffset++] = d;
    }
  }

  return { vertices, indices };
}

function buildHandleArchRaw(
  archRadius: number,
  tubeRadius: number,
  baseY: number,
  arcSegments = 28,
  tubeSegments = 12,
): RawMeshData {
  const vertexCount = (arcSegments + 1) * (tubeSegments + 1);
  const vertices = new Float32Array(vertexCount * 6);
  const indices = new Uint16Array(arcSegments * tubeSegments * 6);

  let vOffset = 0;
  for (let i = 0; i <= arcSegments; i++) {
    // Semi-circular arch anchored from -0.14 rad below the dome top to PI + 0.14
    const t = -0.14 + (i / arcSegments) * (Math.PI + 0.28);
    const ct = Math.cos(t);
    const st = Math.sin(t);

    const cx = archRadius * ct;
    const cy = baseY + archRadius * st;

    for (let j = 0; j <= tubeSegments; j++) {
      const v = (j / tubeSegments) * Math.PI * 2;
      const cv = Math.cos(v);
      const sv = Math.sin(v);

      const nx = cv * ct;
      const ny = cv * st;
      const nz = sv;

      vertices[vOffset++] = cx + tubeRadius * nx;
      vertices[vOffset++] = cy + tubeRadius * ny;
      vertices[vOffset++] = tubeRadius * nz;
      vertices[vOffset++] = nx;
      vertices[vOffset++] = ny;
      vertices[vOffset++] = nz;
    }
  }

  let iOffset = 0;
  const stride = tubeSegments + 1;
  for (let i = 0; i < arcSegments; i++) {
    for (let j = 0; j < tubeSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);

      indices[iOffset++] = a;
      indices[iOffset++] = d;
      indices[iOffset++] = b;
      indices[iOffset++] = b;
      indices[iOffset++] = d;
      indices[iOffset++] = c;
    }
  }

  return { vertices, indices };
}

function mergeRawMeshes(parts: RawMeshData[]): RawMeshData {
  const totalVertices = parts.reduce((sum, p) => sum + p.vertices.length, 0);
  const totalIndices = parts.reduce((sum, p) => sum + p.indices.length, 0);
  const vertices = new Float32Array(totalVertices);
  const indices = new Uint16Array(totalIndices);

  let vCursor = 0;
  let iCursor = 0;
  let vertexOffset = 0;

  for (const part of parts) {
    vertices.set(part.vertices, vCursor);
    for (let i = 0; i < part.indices.length; i++) {
      indices[iCursor + i] = part.indices[i] + vertexOffset;
    }
    vCursor += part.vertices.length;
    iCursor += part.indices.length;
    vertexOffset += part.vertices.length / 6;
  }

  return { vertices, indices };
}

function createProjectionMatrix(
  fovYRad: number,
  aspect: number,
  near: number,
  far: number,
): Float32Array {
  const f = 1 / Math.tan(fovYRad / 2);
  const nf = 1 / (near - far);

  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ]);
}

function createModelViewMatrix(
  pitchRad: number,
  yawRad: number,
  cameraZ: number,
): { modelView: Float32Array; normalMatrix: Float32Array } {
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);
  const cy = Math.cos(yawRad);
  const sy = Math.sin(yawRad);

  // Rotation matrix R = Ry(yaw) * Rx(pitch), stored in column-major order for GLSL
  const m00 = cy;
  const m01 = 0;
  const m02 = -sy;

  const m10 = sp * sy;
  const m11 = cp;
  const m12 = sp * cy;

  const m20 = cp * sy;
  const m21 = -sp;
  const m22 = cp * cy;

  const modelView = new Float32Array([
    m00,
    m01,
    m02,
    0,
    m10,
    m11,
    m12,
    0,
    m20,
    m21,
    m22,
    0,
    0,
    0,
    -cameraZ,
    1,
  ]);

  // Orthonormal rotation => normal matrix equals upper-left 3x3
  const normalMatrix = new Float32Array([m00, m01, m02, m10, m11, m12, m20, m21, m22]);

  return { modelView, normalMatrix };
}

export function createWebGLRenderer(canvas: HTMLCanvasElement): SpatialWebGLRenderer | null {
  const contextOptions: WebGLContextAttributes = {
    alpha: false,
    antialias: true,
    depth: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  };

  const gl2 = canvas.getContext('webgl2', contextOptions) as WebGL2RenderingContext | null;
  const gl = gl2 ?? (canvas.getContext('webgl', contextOptions) as WebGLRenderingContext | null);
  if (!gl) return null;

  const mode: 'webgl2' | 'webgl' = gl2 ? 'webgl2' : 'webgl';
  const program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
  const backdropProgram = createProgram(gl, BACKDROP_VERTEX_SHADER, BACKDROP_FRAGMENT_SHADER);
  if (!program || !backdropProgram) {
    if (program) gl.deleteProgram(program);
    if (backdropProgram) gl.deleteProgram(backdropProgram);
    return null;
  }

  const aPosition = gl.getAttribLocation(program, 'aPosition');
  const aNormal = gl.getAttribLocation(program, 'aNormal');
  const uProjection = gl.getUniformLocation(program, 'uProjection');
  const uModelView = gl.getUniformLocation(program, 'uModelView');
  const uNormalMatrix = gl.getUniformLocation(program, 'uNormalMatrix');
  const uLightDir = gl.getUniformLocation(program, 'uLightDir');
  const uBaseColor = gl.getUniformLocation(program, 'uBaseColor');
  const uEmissive = gl.getUniformLocation(program, 'uEmissive');
  const uRimColor = gl.getUniformLocation(program, 'uRimColor');
  const uKeyColor = gl.getUniformLocation(program, 'uKeyColor');
  const uSpecStrength = gl.getUniformLocation(program, 'uSpecStrength');
  const uShininess = gl.getUniformLocation(program, 'uShininess');
  const uFresnelStrength = gl.getUniformLocation(program, 'uFresnelStrength');
  const uAlpha = gl.getUniformLocation(program, 'uAlpha');
  const uShadingMode = gl.getUniformLocation(program, 'uShadingMode');

  const bPosition = gl.getAttribLocation(backdropProgram, 'aPosition');
  const bHaloCenter = gl.getUniformLocation(backdropProgram, 'uHaloCenter');
  const bHaloColor = gl.getUniformLocation(backdropProgram, 'uHaloColor');
  const bDeepColor = gl.getUniformLocation(backdropProgram, 'uDeepColor');

  const vaoExt = gl2 ? null : gl.getExtension('OES_vertex_array_object');
  const allMeshes: MeshBuffers[] = [];

  const uploadMesh = (raw: RawMeshData): MeshBuffers | null => {
    const vbo = gl.createBuffer();
    const ibo = gl.createBuffer();
    const wireIbo = gl.createBuffer();
    if (!vbo || !ibo || !wireIbo) return null;

    let vao: WebGLVertexArrayObject | null = null;
    if (gl2) {
      vao = gl2.createVertexArray();
      gl2.bindVertexArray(vao);
    } else if (vaoExt) {
      vao = vaoExt.createVertexArrayOES();
      vaoExt.bindVertexArrayOES(vao);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, raw.vertices, gl.STATIC_DRAW);

    const stride = 6 * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(aNormal);
    gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, stride, 3 * Float32Array.BYTES_PER_ELEMENT);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, raw.indices, gl.STATIC_DRAW);

    const triCount = raw.indices.length;
    const wireIndices = new Uint16Array(triCount * 2);
    for (let i = 0, w = 0; i < triCount; i += 3) {
      const a = raw.indices[i]!;
      const b = raw.indices[i + 1]!;
      const c = raw.indices[i + 2]!;
      wireIndices[w++] = a;
      wireIndices[w++] = b;
      wireIndices[w++] = b;
      wireIndices[w++] = c;
      wireIndices[w++] = c;
      wireIndices[w++] = a;
    }

    if (gl2) gl2.bindVertexArray(null);
    else if (vaoExt) vaoExt.bindVertexArrayOES(null);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wireIndices, gl.STATIC_DRAW);

    const buffers: MeshBuffers = {
      vao,
      vbo,
      ibo,
      wireIbo,
      indexCount: raw.indices.length,
      wireCount: wireIndices.length,
    };
    allMeshes.push(buffers);
    return buffers;
  };

  // Backdrop fullscreen triangle strip quad
  const backdropBuffer = gl.createBuffer();
  if (!backdropBuffer) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, backdropBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  // 1. Interlocked concentric rings mesh (matching the classic DS sculpture)
  const ringsRaw = mergeRawMeshes([
    buildTorusRaw(1.04, 0.092, 0.24, -0.58),
    buildTorusRaw(0.81, 0.084, 1.04, 0.86),
    buildTorusRaw(0.59, 0.076, -0.82, -0.87),
  ]);
  const ringsMesh = uploadMesh(ringsRaw);

  // 2. Luz de estúdio 3D procedural meshes: graphite base, diffuser core, top handle, amber dome
  const baseProfile: Array<[number, number]> = [
    [0.0, -1.04],
    [0.54, -1.04],
    [0.555, -1.01],
    [0.555, -0.44],
    [0.54, -0.41],
    [0.44, -0.41],
    [0.44, -0.45],
    [0.0, -0.45],
  ];
  const diffuserProfile: Array<[number, number]> = [
    [0.0, -0.45],
    [0.24, -0.45],
    [0.245, -0.42],
    [0.245, 0.18],
    [0.23, 0.24],
    [0.16, 0.27],
    [0.0, 0.275],
  ];
  const domeProfile: Array<[number, number]> = [
    [0.0, -0.41],
    [0.48, -0.405],
    [0.64, -0.34],
    [0.73, -0.2],
    [0.75, 0.0],
    [0.73, 0.22],
    [0.62, 0.4],
    [0.44, 0.49],
    [0.2, 0.51],
    [0.0, 0.51],
  ];

  const baseMesh = uploadMesh(buildLatheRaw(baseProfile, 48));
  const diffuserMesh = uploadMesh(buildLatheRaw(diffuserProfile, 36));
  const handleMesh = uploadMesh(buildHandleArchRaw(0.39, 0.036, 0.48, 28, 12));
  const domeMesh = uploadMesh(buildLatheRaw(domeProfile, 52));

  if (!ringsMesh || !baseMesh || !diffuserMesh || !handleMesh || !domeMesh) {
    return null;
  }

  let contextLost = false;
  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const bindMesh = (mesh: MeshBuffers) => {
    if (gl2 && mesh.vao) {
      gl2.bindVertexArray(mesh.vao);
      return;
    }
    if (vaoExt && mesh.vao) {
      vaoExt.bindVertexArrayOES(mesh.vao);
      return;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    const stride = 6 * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(aNormal);
    gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, stride, 3 * Float32Array.BYTES_PER_ELEMENT);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
  };

  const drawWireframe = (mesh: MeshBuffers) => {
    if (gl2) gl2.bindVertexArray(null);
    else if (vaoExt) vaoExt.bindVertexArrayOES(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    const stride = 6 * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(aNormal);
    gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, stride, 3 * Float32Array.BYTES_PER_ELEMENT);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.wireIbo);
    gl.drawElements(gl.LINES, mesh.wireCount, gl.UNSIGNED_SHORT, 0);
  };

  const drawBackdrop = (scene: SpatialSceneId, lightX: number, lighting: SpatialLightingId) => {
    gl.useProgram(backdropProgram);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.depthMask(false);

    if (gl2) gl2.bindVertexArray(null);
    else if (vaoExt) vaoExt.bindVertexArrayOES(null);

    gl.bindBuffer(gl.ARRAY_BUFFER, backdropBuffer);
    gl.enableVertexAttribArray(bPosition);
    gl.vertexAttribPointer(bPosition, 2, gl.FLOAT, false, 0, 0);

    const haloX = 0.5 + lightX * 0.14;
    const haloY = scene === 'lamp' ? 0.52 : 0.56;
    gl.uniform2f(bHaloCenter, haloX, haloY);
    if (lighting === 'cool-rim') {
      gl.uniform3f(bHaloColor, 0.1, 0.19, 0.28);
    } else if (lighting === 'backlight') {
      gl.uniform3f(bHaloColor, 0.34, 0.24, 0.06);
    } else if (scene === 'lamp') {
      gl.uniform3f(bHaloColor, 0.255, 0.18, 0.06);
    } else {
      gl.uniform3f(bHaloColor, 0.22, 0.196, 0.059);
    }
    gl.uniform3f(bDeepColor, 0.067, 0.071, 0.035);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const getSceneParts = (scene: SpatialSceneId, material: SpatialMaterialId): MeshPart[] => {
    if (scene === 'rings') {
      const metallic = material === 'metal';
      const glass = material === 'glass';
      return [
        {
          mesh: ringsMesh,
          baseColor: glass ? [0.76, 0.44, 0.1] : metallic ? [0.91, 0.74, 0.15] : [0.82, 0.69, 0.24],
          emissive: glass ? [0.1, 0.045, 0.01] : [0.02, 0.015, 0.0],
          rimColor: [0.992, 0.855, 0.051],
          specStrength: glass ? 0.92 : metallic ? 0.82 : 0.12,
          shininess: glass ? 76 : metallic ? 44 : 10,
          fresnelStrength: glass ? 0.95 : metallic ? 0.48 : 0.18,
          alpha: glass ? 0.54 : 1.0,
          transparent: glass,
        },
      ];
    }

    const metallic = material === 'metal';
    const glassMode = material === 'glass';
    const domeOpaque = material === 'matte';

    return [
      {
        mesh: baseMesh,
        baseColor: metallic ? [0.22, 0.23, 0.21] : [0.18, 0.19, 0.17],
        emissive: [0.01, 0.01, 0.008],
        rimColor: [0.74, 0.58, 0.22],
        specStrength: metallic ? 0.52 : 0.18,
        shininess: metallic ? 34 : 12,
        fresnelStrength: metallic ? 0.34 : 0.12,
        alpha: 1.0,
        transparent: false,
      },
      {
        mesh: handleMesh,
        baseColor: metallic ? [0.29, 0.3, 0.27] : [0.22, 0.23, 0.21],
        emissive: [0.01, 0.01, 0.008],
        rimColor: [0.96, 0.8, 0.22],
        specStrength: metallic ? 0.72 : 0.22,
        shininess: 48,
        fresnelStrength: 0.4,
        alpha: 1.0,
        transparent: false,
      },
      {
        mesh: diffuserMesh,
        baseColor: [1.0, 0.86, 0.55],
        emissive: [0.68, 0.42, 0.11],
        rimColor: [1.0, 0.94, 0.76],
        specStrength: 0.08,
        shininess: 8,
        fresnelStrength: 0.24,
        alpha: 1.0,
        transparent: false,
      },
      {
        mesh: domeMesh,
        baseColor: domeOpaque ? [0.72, 0.44, 0.12] : [0.8, 0.42, 0.08],
        emissive: [0.12, 0.05, 0.01],
        rimColor: [1.0, 0.84, 0.32],
        specStrength: domeOpaque ? 0.24 : 0.96,
        shininess: domeOpaque ? 14 : 84,
        fresnelStrength: domeOpaque ? 0.3 : glassMode ? 1.05 : 0.88,
        alpha: domeOpaque ? 0.86 : glassMode ? 0.42 : 0.52,
        transparent: true,
      },
    ];
  };

  const render = (params: SpatialRenderParams) => {
    if (contextLost || gl.isContextLost()) return;

    const width = canvas.width;
    const height = canvas.height;
    if (width === 0 || height === 0) return;

    gl.viewport(0, 0, width, height);
    gl.clearColor(0.067, 0.071, 0.035, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const lighting = params.lighting ?? 'amber';
    const shading = params.shading ?? 'shaded';
    drawBackdrop(params.scene, params.lightX, lighting);

    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);

    const fovY = 2 * Math.atan(180 / Math.max(120, params.focal));
    const aspect = width / height;
    const projection = createProjectionMatrix(fovY, aspect, 0.2, 24.0);
    const cameraDist = params.scene === 'lamp' ? 4.35 : 3.75;
    const pitchRad = (params.pitchDeg * Math.PI) / 180;
    const yawRad = (params.yawDeg * Math.PI) / 180;
    const { modelView, normalMatrix } = createModelViewMatrix(pitchRad, yawRad, cameraDist);

    const lx = params.lightX;
    const ly = lighting === 'backlight' ? 0.35 : 0.62;
    const lz = lighting === 'backlight' ? -0.78 : 0.84;
    const lightLen = Math.hypot(lx, ly, lz) || 1;

    gl.uniformMatrix4fv(uProjection, false, projection);
    gl.uniformMatrix4fv(uModelView, false, modelView);
    gl.uniformMatrix3fv(uNormalMatrix, false, normalMatrix);
    gl.uniform3f(uLightDir, lx / lightLen, ly / lightLen, lz / lightLen);
    if (lighting === 'cool-rim') gl.uniform3f(uKeyColor, 0.82, 0.92, 1.0);
    else if (lighting === 'backlight') gl.uniform3f(uKeyColor, 1.0, 0.84, 0.42);
    else gl.uniform3f(uKeyColor, 1.0, 0.96, 0.84);

    const parts = getSceneParts(params.scene, params.material);
    const opaqueParts = parts.filter((part) => !part.transparent);
    const transparentParts = parts.filter((part) => part.transparent);

    const applyPartUniforms = (part: MeshPart, modeCode: number) => {
      const rimScale = lighting === 'backlight' ? 1.5 : 1.0;
      const rim = lighting === 'cool-rim' ? [0.56, 0.84, 1.0] : part.rimColor;
      gl.uniform3fv(uBaseColor, part.baseColor);
      gl.uniform3fv(uEmissive, part.emissive);
      gl.uniform3fv(uRimColor, rim);
      gl.uniform1f(uSpecStrength, part.specStrength);
      gl.uniform1f(uShininess, part.shininess);
      gl.uniform1f(uFresnelStrength, part.fresnelStrength * rimScale);
      gl.uniform1f(uAlpha, part.alpha);
      gl.uniform1i(uShadingMode, modeCode);
    };

    if (shading === 'wireframe') {
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.cullFace(gl.BACK);
      for (const part of parts) {
        applyPartUniforms(part, 3);
        bindMesh(part.mesh);
        gl.drawElements(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_SHORT, 0);
      }
      gl.depthFunc(gl.LEQUAL);
      for (const part of parts) {
        applyPartUniforms(part, 1);
        drawWireframe(part.mesh);
      }
      return;
    }

    const modeCode = shading === 'normals' ? 2 : 0;

    // Pass 1: Opaque geometry
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.cullFace(gl.BACK);
    for (const part of opaqueParts) {
      applyPartUniforms(part, modeCode);
      bindMesh(part.mesh);
      gl.drawElements(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_SHORT, 0);
    }

    // Pass 2: Translucent glass/amber shell (back faces then front faces)
    if (transparentParts.length > 0) {
      if (shading !== 'normals') {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
      }

      for (const part of transparentParts) {
        applyPartUniforms(part, modeCode);
        bindMesh(part.mesh);
        gl.cullFace(gl.FRONT);
        gl.drawElements(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_SHORT, 0);
        gl.cullFace(gl.BACK);
        gl.drawElements(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_SHORT, 0);
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  };

  const resize = (width: number, height: number) => {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const dispose = () => {
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);

    for (const mesh of allMeshes) {
      gl.deleteBuffer(mesh.vbo);
      gl.deleteBuffer(mesh.ibo);
      gl.deleteBuffer(mesh.wireIbo);
      if (mesh.vao) {
        if (gl2) gl2.deleteVertexArray(mesh.vao);
        else if (vaoExt) vaoExt.deleteVertexArrayOES(mesh.vao);
      }
    }
    gl.deleteBuffer(backdropBuffer);
    gl.deleteProgram(program);
    gl.deleteProgram(backdropProgram);
  };

  return {
    mode,
    render,
    resize,
    isContextLost: () => contextLost || gl.isContextLost(),
    dispose,
  };
}
