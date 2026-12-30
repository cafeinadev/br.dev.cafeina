// Links e QR Codes da realidade aumentada (#209), escritos no HTML durante o build.
//   {{AR:<id>}}               URL do USDZ no R2, lida de apps/lab/media/models.json
//   {{SPLAT:<id>}}            URL da captura em Gaussian Splatting (#210), de splats.json
//   <!-- @qr <rota> -->       SVG com o endereço publicado da rota do Lab, sem JavaScript
import qrcode from 'qrcode-generator';
import { loadModelsManifest, loadSplatsManifest } from './media-upload.mjs';

/** QR Code em SVG, com a margem de 4 módulos da norma. */
export function qrSvg(url) {
  const code = qrcode(0, 'M');
  code.addData(url);
  code.make();
  const count = code.getModuleCount();
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!code.isDark(row, col)) continue;
      let run = 1;
      while (col + run < count && code.isDark(row, col + run)) run += 1;
      path += `M${col + 4} ${row + 4}h${run}v1h-${run}z`;
      col += run;
    }
  }
  const size = count + 8;
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="QR Code para ${url}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${path}"/></svg>`;
}

export function arLinks(html, labOrigin) {
  if (!/\{\{(AR|SPLAT):|@qr /.test(html)) return html;
  const files = [
    ...loadModelsManifest().models.map(({ id, url }) => [`AR:${id}`, url]),
    ...loadSplatsManifest().splats.map(({ id, url }) => [`SPLAT:${id}`, url]),
  ];
  const urls = new Map(files);
  return html
    .replace(/\{\{((?:AR|SPLAT):[a-z0-9-]+)\}\}/g, (_, id) => {
      if (!urls.has(id)) throw new Error(`Modelo desconhecido: ${id}`);
      return urls.get(id);
    })
    .replace(/<!--\s*@qr\s+(\S+)\s*-->/g, (_, route) => qrSvg(labOrigin + route));
}
