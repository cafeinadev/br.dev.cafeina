import type { Page } from '@playwright/test';

/** Um quadro para desenhar fora da tela nos dois backends, com os mesmos floats de uniforms. */
export interface ParityFrame {
  wgsl: string;
  vertex: string;
  fragment: string;
  /** Campos do GLSL e a posição de cada um no buffer. */
  fields: { name: string; at: number; size: 1 | 2 | 4 }[];
  values: number[];
  /** Textura de teste desenhada em canvas; `flip` repete o UNPACK_FLIP_Y do WebGL. */
  texture?: { flip: boolean; bindings: [texture: number, sampler: number] };
  size: [width: number, height: number];
}

export interface ParityResult {
  reason?: string;
  errors: string[];
  /** Diferença por canal, de 0 a 255. */
  mean: number;
  p99: number;
  /** Fração dos pixels com algum canal acima de 16. */
  changed: number;
  colors: number;
  wgpu: number[];
  webgl: number[];
}

/** Compila o WGSL no Tint e o GLSL no WebGL2 e mede a diferença entre as duas imagens. */
export const compareBackends = (page: Page, frame: ParityFrame): Promise<ParityResult> =>
  page.evaluate(async ({ wgsl, vertex, fragment, fields, values, texture, size }) => {
    const [width, height] = size;
    const errors: string[] = [];
    const art = document.createElement('canvas');
    art.width = 512;
    art.height = 256;
    const ctx = art.getContext('2d')!;
    const shade = ctx.createLinearGradient(0, 0, 512, 256);
    shade.addColorStop(0, '#111209');
    shade.addColorStop(1, '#fdda0d');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#fff';
    ctx.fillRect(60, 40, 180, 70);

    // WebGPU
    const adapter = await navigator.gpu?.requestAdapter();
    const none = { errors, mean: 255, p99: 255, changed: 1, colors: 0, wgpu: [], webgl: [] };
    if (!adapter) return { ...none, reason: 'sem adaptador WebGPU' };
    const device = await adapter.requestDevice();
    const module = device.createShaderModule({ code: wgsl });
    const info = await module.getCompilationInfo();
    errors.push(...info.messages.filter((m) => m.type === 'error').map((m) => m.message));
    if (errors.length) return none;
    const uniform = device.createBuffer({ size: values.length * 4, usage: 0x40 | 0x08 });
    device.queue.writeBuffer(uniform, 0, new Float32Array(values));
    const pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs_main' },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format: 'rgba8unorm' }] },
    });
    const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer: uniform } }];
    if (texture) {
      const image = device.createTexture({
        size: [art.width, art.height],
        format: 'rgba8unorm',
        usage: 0x04 | 0x02 | 0x10,
      });
      device.queue.copyExternalImageToTexture({ source: art }, { texture: image }, [
        art.width,
        art.height,
      ]);
      const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
      entries.push(
        { binding: texture.bindings[0], resource: image.createView() },
        { binding: texture.bindings[1], resource: sampler },
      );
    }
    const target = device.createTexture({ size, format: 'rgba8unorm', usage: 0x10 | 0x01 });
    const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
    const readback = device.createBuffer({ size: bytesPerRow * height, usage: 0x01 | 0x08 });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(
      0,
      device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }),
    );
    pass.draw(3);
    pass.end();
    encoder.copyTextureToBuffer({ texture: target }, { buffer: readback, bytesPerRow }, size);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(0x1);
    const rows = new Uint8Array(readback.getMappedRange()).slice();
    device.destroy();

    // WebGL2
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })!;
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        errors.push(gl.getShaderInfoLog(shader) || 'GLSL não compilou');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      errors.push(gl.getProgramInfoLog(program) || 'GLSL não ligou');
    if (errors.length) return none;
    gl.useProgram(program);
    // Os vertex shaders do GLSL ES 1.00 leem aPos; os do 3.00 usam gl_VertexID.
    const aPos = gl.getAttribLocation(program, 'aPos');
    if (aPos >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    }
    for (const { name, at, size: n } of fields)
      gl[`uniform${n}fv`](gl.getUniformLocation(program, name), values.slice(at, at + n));
    if (texture) {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, texture.flip);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
    }
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const drawn = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, drawn);

    const wgpu: number[] = [];
    const webgl: number[] = [];
    const diffs: number[] = [];
    const colors = new Set<number>();
    let changed = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const a = y * bytesPerRow + x * 4;
        // readPixels começa embaixo.
        const b = ((height - 1 - y) * width + x) * 4;
        let worst = 0;
        for (let c = 0; c < 3; c++) {
          const diff = Math.abs(rows[a + c] - drawn[b + c]);
          diffs.push(diff);
          worst = Math.max(worst, diff);
          wgpu.push(rows[a + c]);
          webgl.push(drawn[b + c]);
        }
        if (worst > 16) changed++;
        colors.add((rows[a] << 16) | (rows[a + 1] << 8) | rows[a + 2]);
      }
    diffs.sort((a, b) => a - b);
    return {
      errors,
      mean: diffs.reduce((sum, d) => sum + d, 0) / diffs.length,
      p99: diffs[Math.floor(diffs.length * 0.99)],
      changed: changed / (width * height),
      colors: colors.size,
      wgpu,
      webgl,
    };
  }, frame);
