/**
 * WebGPU em software com o canvas apresentado na tela (#202). No Linux sem GPU, apresentar um
 * canvas WebGPU derruba o processo de GPU, a menos que a composição também passe pelo Vulkan do
 * SwiftShader. No macOS o adaptador em software basta.
 */
export const PRESENTED_WEBGPU_ARGS = [
  '--enable-unsafe-webgpu',
  '--use-webgpu-adapter=swiftshader',
  ...(process.platform === 'linux'
    ? ['--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader']
    : []),
];
