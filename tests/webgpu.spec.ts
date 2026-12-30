import { readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { SDF_SHADER } from '../apps/lab/sdf-field-shaders';
import { SDF_STUDIO_SHADER } from '../apps/lab/sdf-studio-shaders';
import { GLSL_VERTEX, toGlsl, toWgsl, type ShaderSource } from '../apps/lab/shader-source';
import { vfxShader, type ShaderId } from '../apps/lab/vfx-shaders';
import { compareBackends } from './fixtures/shader-parity';

/**
 * Renderer WebGPU do VFX Bench com WebGPU real em software (SwiftShader, projeto
 * chromium-webgpu) (#57). Usa o chunk de produção vfx-webgpu num canvas que nunca é
 * apresentado: na CI headless a apresentação do canvas WebGPU derruba o processo de GPU, então
 * o teste valida compilação (Tint), pipelines, uniforms, textura e leitura fora da tela, que é o
 * mesmo caminho do export PNG. O seletor e o fallback da interface são cobertos no projeto
 * chromium (sem adaptador), em tests/design-system.spec.ts.
 */

const SHADERS = ['fbm', 'ribbed', 'bayer', 'bloom'] as const;
const chunk = readdirSync('dist/integration/assets').find((file) =>
  /^vfx-webgpu-.*\.js$/.test(file),
);

test('WGSL compila no Tint e o renderer WebGPU desenha os 4 shaders fora da tela', async ({
  page,
}) => {
  expect(chunk, 'chunk vfx-webgpu no build').toBeTruthy();
  await page.goto('/engineering/');

  const results = await page.evaluate(
    async ({ url, shaders }) => {
      const { createWebGpuRenderer } = await import(url);
      const texture = document.createElement('canvas');
      texture.width = 640;
      texture.height = 360;
      const ctx = texture.getContext('2d')!;
      ctx.fillStyle = '#111209';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 96px Arial';
      ctx.fillText('CAFEÍNA', 32, 200);

      const result = await createWebGpuRenderer(document.createElement('canvas'), texture);
      if ('reason' in result) return { reason: result.reason as string };
      const renderer = result.renderer;
      const out: Record<string, { errors: string[]; colors: number; size: string }> = {};
      for (const id of shaders) {
        const errors: string[] = await renderer.compilationErrors(id);
        const image: ImageData = await renderer.snapshot(
          id,
          { time: 1.25, seed: 42, freq: 4.5, intensity: 1, pointerX: 0.08, pointerY: 0.04 },
          480,
          270,
        );
        const colors = new Set<number>();
        for (let i = 0; i < image.data.length; i += 4)
          colors.add((image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2]);
        out[id] = { errors, colors: colors.size, size: `${image.width}x${image.height}` };
      }
      return { out };
    },
    { url: `/assets/${chunk}`, shaders: [...SHADERS] },
  );

  expect(results.reason, 'adaptador WebGPU (SwiftShader)').toBeUndefined();
  for (const id of SHADERS) {
    const shader = results.out![id];
    expect(shader.errors, `WGSL de ${id}`).toEqual([]);
    expect(shader.size).toBe('480x270');
    // Bayer é bicolor; os demais têm gradientes. Um quadro vazio teria uma cor só.
    expect(shader.colors, `quadro WebGPU de ${id}`).toBeGreaterThan(1);
  }
});

const particlesChunk = readdirSync('dist/integration/assets').find((file) =>
  /^vfx-particles-gpu-.*\.js$/.test(file),
);

for (const [render, software] of [
  ['instanciado', false],
  ['em pontos (GPU de software)', true],
] as const)
  test(`compute WGSL integra 100 mil partículas e o render ${render} desenha fora da tela (#58)`, async ({
    page,
  }) => {
    expect(particlesChunk, 'chunk vfx-particles-gpu no build').toBeTruthy();
    await page.goto('/engineering/');

    const result = await page.evaluate(
      async ([url, software]) => {
        const { createParticleEngine } = await import(url);
        // MAX_PARTICLES não é exportado pelo chunk (só createParticleEngine é usado pela rota).
        const MAX_PARTICLES = 100_000;
        const created = await createParticleEngine(document.createElement('canvas'), software);
        if ('reason' in created) return { reason: created.reason as string };
        const engine = created.engine;
        const errors: string[] = await engine.compilationErrors();
        const state = {
          dt: 1 / 60,
          time: 0,
          count: MAX_PARTICLES,
          mode: 'flow',
          pointerX: 0.2,
          pointerY: -0.1,
          pointerActive: true,
        };
        const before: Float32Array = await engine.readParticles(MAX_PARTICLES);
        const t0 = performance.now();
        engine.step(state, 30, 640, 360);
        const after: Float32Array = await engine.readParticles(MAX_PARTICLES);
        const stepMs = performance.now() - t0;
        let moved = 0;
        let inside = 0;
        for (let i = 0; i < MAX_PARTICLES; i++) {
          const dx = after[i * 4] - before[i * 4];
          const dy = after[i * 4 + 1] - before[i * 4 + 1];
          if (Math.hypot(dx, dy) > 1e-4) moved++;
          if (Math.abs(after[i * 4]) <= 1 && Math.abs(after[i * 4 + 1]) <= 1) inside++;
        }
        const image: ImageData = await engine.snapshot({ ...state, mode: 'vortex' }, 480, 270);
        let lit = 0;
        for (let i = 0; i < image.data.length; i += 4) if (image.data[i] > 40) lit++;
        engine.destroy();
        return {
          errors,
          moved,
          inside,
          lit,
          total: MAX_PARTICLES,
          stepMs,
          size: `${image.width}x${image.height}`,
        };
      },
      [`/assets/${particlesChunk}`, software] as const,
    );

    expect(result.reason, 'adaptador WebGPU (SwiftShader)').toBeUndefined();
    expect(result.errors).toEqual([]);
    // O compute pass mexeu em praticamente todas as partículas e manteve todas no domínio [-1, 1].
    expect(result.moved).toBeGreaterThan(result.total! * 0.95);
    expect(result.inside).toBe(result.total);
    expect(result.size).toBe('480x270');
    // Quadro com partículas âmbar acesas sobre o fundo grafite.
    expect(result.lit).toBeGreaterThan(2_000);
    console.log(
      `[vfx-particles] 30 passos de ${result.total} partículas em ${Math.round(result.stepMs!)} ms (SwiftShader)`,
    );
  });

const sdfChunk = readdirSync('dist/integration/assets').find((file) =>
  /^sdf-field-gpu-.*\.js$/.test(file),
);

test('fundo SDF: WGSL compila no Tint e desenha formas, luz e sombra marchada fora da tela (#75)', async ({
  page,
}) => {
  expect(sdfChunk, 'chunk sdf-field-gpu no build').toBeTruthy();
  await page.goto('/engineering/');

  const result = await page.evaluate(async (url) => {
    const { createSdfGpu } = await import(url);
    const created = await createSdfGpu(document.createElement('canvas'));
    if ('reason' in created) return { reason: created.reason as string };
    const gpu = created.renderer;
    const errors: string[] = await gpu.compilationErrors();
    const frame = async (steps: number) => {
      // res, ponteiro, tempo, rolagem (raio encaixado no hexágono), passos e energia.
      const image: ImageData = await gpu.snapshot(
        new Float32Array([480, 270, 0.6, 0.5, 2, 0.6, steps, 0]),
        480,
        270,
      );
      let rim = 0;
      let sum = 0;
      for (let i = 0; i < image.data.length; i += 4) {
        // Borda amarela das formas: vermelho e verde altos, azul baixo.
        if (image.data[i] > 200 && image.data[i + 1] > 170 && image.data[i + 2] < 120) rim++;
        sum += image.data[i];
      }
      return { rim, sum, size: `${image.width}x${image.height}` };
    };
    const low = await frame(12);
    const high = await frame(40);
    gpu.dispose();
    return { errors, low, high };
  }, `/assets/${sdfChunk}`);

  expect(result.reason, 'adaptador WebGPU (SwiftShader)').toBeUndefined();
  expect(result.errors).toEqual([]);
  expect(result.high!.size).toBe('480x270');
  expect(result.high!.rim, 'contorno das formas da marca').toBeGreaterThan(200);
  // Mais passos de marcha mudam a sombra: os dois quadros não são idênticos.
  expect(result.high!.sum).not.toBe(result.low!.sum);
});

const studioChunk = readdirSync('dist/integration/assets').find((file) =>
  /^sdf-studio-gpu-.*\.js$/.test(file),
);
const studioText = readdirSync('dist/integration/assets').find((file) =>
  /^sdf-text-.*\.png$/.test(file),
);

test('texto SDF e ray marching: WGSL compila no Tint e desenha os dois modos fora da tela (#67)', async ({
  page,
}) => {
  expect(studioChunk, 'chunk sdf-studio-gpu no build').toBeTruthy();
  expect(studioText, 'campo do texto no build').toBeTruthy();
  await page.goto('/engineering/');

  const result = await page.evaluate(
    async ([url, png]) => {
      const { createSdfStudioGpu } = await import(url);
      const bitmap = await createImageBitmap(await (await fetch(png)).blob());
      const created = await createSdfStudioGpu(document.createElement('canvas'), bitmap);
      if ('reason' in created) return { reason: created.reason as string };
      const gpu = created.renderer;
      const errors: string[] = await gpu.compilationErrors();
      // res, tempo, modo | passos, zoom, fusão, energia | giro, inclinação, ponteiro.
      const frame = async (mode: number, steps: number) => {
        const image: ImageData = await gpu.snapshot(
          new Float32Array([480, 270, 0.2, mode, steps, 1, 0, 0, 0.35, 0.31, 0, 0]),
          480,
          270,
        );
        let lit = 0;
        let sum = 0;
        for (let i = 0; i < image.data.length; i += 4) {
          if (image.data[i] > 200 && image.data[i + 1] > 170 && image.data[i + 2] < 90) lit++;
          sum += image.data[i];
        }
        return { lit, sum, size: `${image.width}x${image.height}` };
      };
      const text = await frame(0, 128);
      const low = await frame(1, 48);
      const high = await frame(1, 128);
      gpu.dispose();
      return { errors, text, low, high };
    },
    [`/assets/${studioChunk}`, `/assets/${studioText}`],
  );

  expect(result.reason, 'adaptador WebGPU (SwiftShader)').toBeUndefined();
  expect(result.errors).toEqual([]);
  expect(result.text!.size).toBe('480x270');
  expect(result.text!.lit, 'letras do texto SDF').toBeGreaterThan(1_500);
  expect(result.high!.lit, 'prisma amarelo do ray marching').toBeGreaterThan(300);
  // Mais passos de marcha mudam a sombra: os dois quadros não são idênticos.
  expect(result.high!.sum).not.toBe(result.low!.sum);
});

test('Do grão ao raio: ray marching em TSL abre em WebGPU ou cai para WebGL2 com o motivo', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/lab/vfx/');
  await page.locator('#ray-cafe').scrollIntoViewIfNeeded();
  await page.locator('#rc-load').click();
  const stage = page.locator('#rc-stage');
  const status = page.locator('#rc-status');
  // Qualquer desfecho encerra a espera; se a cena desistiu, a falha mostra o motivo.
  await expect(stage).toHaveAttribute('data-backend', /./, { timeout: 60_000 });
  await expect(status).not.toContainText('Pôster estático');
  await expect(stage).toHaveAttribute('data-backend', /^(WebGPU|WebGL2)$/);
  if ((await stage.getAttribute('data-backend')) === 'WebGL2')
    await expect(status).toContainText('WebGPU indisponível:');
  else await expect(status).toContainText('Cena 3D ativa em WebGPU');
  await expect(page.locator('#rc-canvas')).toBeVisible();
  console.log(`[ray-cafe] ${await status.textContent()}`);
});

test('Produto 3D: WebGPURenderer do Three.js desenha em WebGPU ou cai para WebGL2 com o motivo (#71)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // Na CI headless a apresentação do canvas WebGPU derruba o processo de GPU (ver acima): a
  // prova de vida do chunk detecta isso e a mesma cena reabre em WebGL2, com o motivo no status.
  await page.goto('/lab/spatial/');
  await page.locator('#product-3d').scrollIntoViewIfNeeded();
  await page.locator('#p3d-load').click();
  const stage = page.locator('#p3d-stage');
  await expect(stage).toHaveAttribute('data-backend', /^(WebGPU|WebGL2)$/, { timeout: 60_000 });
  const backend = await stage.getAttribute('data-backend');
  const status = page.locator('#p3d-status');
  if (backend === 'WebGL2') await expect(status).toContainText('WebGPU indisponível:');
  else await expect(status).toContainText('Cena 3D ativa em WebGPU');
  await expect(page.locator('#p3d-canvas')).toBeVisible();
  console.log(`[product-3d] ${await status.textContent()}`);
});

/** Um quadro por shader, com os floats na ordem de `uniforms`, depois de `res`. */
const PARITY: [label: string, source: ShaderSource, values: number[]][] = [
  ['fundo SDF', SDF_SHADER, [0.3, 0.2, 7.3, 0.2, 24, 0.8]],
  ['texto SDF', SDF_STUDIO_SHADER, [0.2, 0, 48, 3, 0.6, 0.5, 0.35, 0.31, 0.2, -0.3]],
  ['ray marching', SDF_STUDIO_SHADER, [2.2, 1, 48, 1, 0, 0.9, 1.35, 0.2, 0.2, 0.3]],
  ...(['fbm', 'ribbed', 'bayer', 'bloom'] as ShaderId[]).map(
    (id): [string, ShaderSource, number[]] => [id, vfxShader(id), [0.08, 0.04, 1.25, 42, 4.5, 1]],
  ),
];

for (const [label, source, values] of PARITY)
  test(`fonte única: ${label} sai igual em WGSL e GLSL (#204)`, async ({ page }) => {
    await page.goto('/engineering/');
    const size: [number, number] = [320, 180];
    let at = 0;
    const fields = source.uniforms.map(([name, type]) => {
      const floats = type === 'vec2f' ? 2 : 1;
      at += floats;
      return { name: `u.${name}`, at: at - floats, size: floats } as const;
    });
    const wgsl = toWgsl(source);
    // Com layout automático, o WebGPU recusa a textura que o shader não lê.
    const texture = source.body.includes('texel(') && {
      flip: source.texture === 'top',
      bindings: [1, 2] as [number, number],
    };
    // O VFX Bench ainda aceita WebGL1, então o GLSL ES 1.00 dele também é comparado.
    const targets = [{ vertex: GLSL_VERTEX, fragment: toGlsl(source) }];
    if (source.texture === 'top')
      targets.push({
        vertex:
          'attribute vec2 aPos; varying vec2 v_uv; void main() { v_uv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }',
        fragment: toGlsl(source, 100),
      });
    for (const glsl of targets) {
      const result = await compareBackends(page, {
        wgsl,
        ...glsl,
        fields,
        values: [...size, ...values],
        texture: texture || undefined,
        size,
      });
      expect(result.reason, 'adaptador WebGPU (SwiftShader)').toBeUndefined();
      expect(result.errors).toEqual([]);
      expect(result.colors, 'quadro com desenho').toBeGreaterThan(1);
      expect(result.mean, 'diferença média por canal').toBeLessThan(0.5);
      // Só o antialias da borda do texto (fwidth) muda um pouco entre os dois compiladores.
      expect(result.changed, 'pixels diferentes').toBeLessThan(0.005);
    }
  });
