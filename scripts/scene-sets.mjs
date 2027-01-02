// Cena dividida em vários .glb (routes.json, bundles.sceneSets): confere quantos arquivos saíram no
// build e a soma deles. O teto de cada arquivo continua em bundles.modelBytes.

/**
 * @param {{name: string, filePrefix: string, files: number, totalBytes: number}[]} limits
 * @param {{name: string, bytes: number}[]} assets arquivos do build
 */
export function measureSceneSets(limits = [], assets = []) {
  const errors = [];
  const sets = limits.map(({ name, filePrefix, files, totalBytes }) => {
    const found = assets.filter(
      (asset) => asset.name.startsWith(filePrefix) && asset.name.endsWith('.glb'),
    );
    const bytes = found.reduce((sum, asset) => sum + asset.bytes, 0);
    if (found.length !== files)
      errors.push(`Cena ${name}: ${found.length} modelos no build, esperados ${files}.`);
    if (bytes > totalBytes)
      errors.push(`Cena ${name} acima do teto do conjunto: ${bytes} B (limite ${totalBytes} B).`);
    return { name, files: found.length, bytes, totalBytes };
  });
  return { sets, errors };
}
