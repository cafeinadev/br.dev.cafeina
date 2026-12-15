import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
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
      testIgnore: /webgpu\.spec\.ts/,
    },
    {
      // WebGPU em software (SwiftShader): compila o WGSL com o Tint e renderiza sem GPU física (#57).
      name: 'chromium-webgpu',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        // Vulkan em SwiftShader: sem ele o canvas WebGPU derruba a instância no modo headless.
        launchOptions: {
          args: [
            '--enable-unsafe-webgpu',
            '--use-webgpu-adapter=swiftshader',
            '--use-angle=vulkan',
            '--enable-features=Vulkan',
            '--use-vulkan=swiftshader',
          ],
        },
      },
      testMatch: /webgpu\.spec\.ts/,
    },
  ],
  webServer: [
    {
      command: 'APP=design-system npx vite preview --host 127.0.0.1 --port 4300 --strictPort',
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
