export const MAX_PHOTO_BYTES = 90 * 1024;
export const MAX_VIDEO_BYTES = 2 * 1024 * 1024;
export const PHOTO_LIMIT = `${MAX_PHOTO_BYTES / 1024} KiB`;
export const VIDEO_LIMIT = `${MAX_VIDEO_BYTES / 1024 ** 2} MiB`;
export const MAX_SVG_BYTES = 32 * 1024;

// Filme com mais de 1 minuto, só no R2 e com preload="none": 60 KiB por segundo, a mesma
// taxa dos reels de 35 s que cabem em 2 MiB.
export const LONG_VIDEO_SECONDS = 60;
export const LONG_VIDEO_BYTES_PER_SECOND = 60 * 1024;
export const maxHostedVideoBytes = (seconds) =>
  seconds > LONG_VIDEO_SECONDS ? seconds * LONG_VIDEO_BYTES_PER_SECOND : MAX_VIDEO_BYTES;

/** Teto de cada modelo USDZ de realidade aumentada, só no R2 (#209). */
export const MAX_AR_MODEL_BYTES = 8 * 1024 * 1024;

/** Teto de cada captura em Gaussian Splatting, só no R2 e baixada no clique (#210). */
export const MAX_SPLAT_BYTES = 3 * 1024 * 1024;

/** Teto do modelo de IA que roda no navegador, só no R2 e com autorização do visitante (#211). */
export const MAX_AI_MODEL_BYTES = 32 * 1024 * 1024;
