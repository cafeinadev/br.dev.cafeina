import { defineConfig, devices } from '@playwright/test';

// O projeto "visual" (#55) só roda quando PW_VISUAL=1: as baselines dependem das fontes e do
// antialias da imagem Docker do Playwright usada na CI e em `npm run visual:update`.
const visualProject = {
  name: 'visual',
  use: { ...devices['Desktop Chrome'] },
  testMatch: /visual\.spec\.ts/,
};

export default defineConfig({
  testDir: './tests',
  snapshotPathTemplate: 'tests/visual/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, threshold: 0.2 } },
  fullyParallel: true,
  // A CI divide o E2E em shards e escolhe os workers por máquina (PW_WORKERS). Sem a variável,
  // vale o padrão do Playwright: metade dos núcleos.
  workers: process.env.PW_WORKERS ? Number(process.env.PW_WORKERS) : undefined,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4300',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: /(webgpu|visual|web-vitals)\.spec\.ts/,
    },
    {
      // Medição, não interação: roda à parte (npm run test:vitals), uma página por vez. Ao lado de
      // outro teste, as cenas 3D em GPU de software disputam a CPU e entram na conta da página.
      name: 'web-vitals',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /web-vitals\.spec\.ts/,
      workers: 1,
      outputDir: 'test-results/web-vitals-traces',
    },
    {
      // WebGPU em software (SwiftShader): compila o WGSL com o Tint e renderiza sem GPU física (#57).
      name: 'chromium-webgpu',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        launchOptions: { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] },
      },
      testMatch: /webgpu\.spec\.ts/,
    },
    ...(process.env.PW_VISUAL === '1' ? [visualProject] : []),
  ],
  webServer: [
    {
      command: 'APP=integration npx vite preview --host 127.0.0.1 --port 4300 --strictPort',
      url: 'http://127.0.0.1:4300',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      // Landing (#50): servida a partir de dist/landing; os testes usam URL absoluta.
      command: 'APP=landing npx vite preview --host 127.0.0.1 --port 4201 --strictPort',
      url: 'http://127.0.0.1:4201',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
