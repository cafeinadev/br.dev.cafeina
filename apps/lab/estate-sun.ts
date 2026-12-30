/**
 * Estudo de insolação das varandas de /lab/real-estate/ (#172), carregado quando a seção se
 * aproxima. As contas do sol e a frase do readout ficam aqui; o prédio do Blender e o Three.js
 * chegam em seguida (estate-sun-scene.ts) e a cena só redesenha quando a hora, a data, o andar ou
 * o tamanho mudam. Sem GPU ou sem JavaScript ficam o pôster e a tabela, calculados com a mesma
 * latitude e as mesmas medidas.
 */
import { predio } from '../../creative/3d/blueprint.json';
import type { SunScene } from './estate-sun-scene';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';

const MODEL_URL = new URL('./media/predio.glb', import.meta.url).href;
const LATITUDE = -8.42;
const DECLINATION: Record<string, number> = { jun: 23.44, equinocio: 0, dez: -23.44 };
type WindSeasonKey = keyof typeof predio.ventos;
const DATE_TO_WIND: Record<string, WindSeasonKey> = {
  jun: 'outonoInverno',
  equinocio: 'outonoInverno',
  dez: 'primaveraVerao',
};
const WIND_TO_DATE: Record<WindSeasonKey, string> = {
  outonoInverno: 'jun',
  primaveraVerao: 'dez',
};
const rad = Math.PI / 180;

/** Direção do sol (x leste, y para cima, z norte) na hora solar h. */
export function sunDirection(hour: number, declination: number): [number, number, number] {
  const H = (hour - 12) * 15 * rad;
  const d = declination * rad;
  const f = LATITUDE * rad;
  return [
    -Math.cos(d) * Math.sin(H),
    Math.sin(d) * Math.sin(f) + Math.cos(d) * Math.cos(f) * Math.cos(H),
    Math.sin(d) * Math.cos(f) - Math.cos(d) * Math.sin(f) * Math.cos(H),
  ];
}

const POINTS = ['norte', 'nordeste', 'leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste'];

export function formatHour(hour: number): string {
  const minutes = Math.round(hour * 60);
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
}

/** Frase do readout: altura, rumo e se a fachada leste (das varandas) recebe sol direto. */
export function describeSun(hour: number, declination: number): string {
  const [x, y, z] = sunDirection(hour, declination);
  const time = formatHour(hour);
  if (y <= 0) return `${time}: o sol está abaixo do horizonte.`;
  const altitude = Math.round(Math.asin(y) / rad);
  const azimuth = (Math.atan2(x, z) / rad + 360) % 360;
  const point = POINTS[Math.round(azimuth / 45) % 8];
  const balcony =
    x > 0 ? 'As varandas do leste recebem sol direto.' : 'As varandas do leste estão na sombra.';
  return `${time}: sol a ${altitude}° de altura, a ${point}. ${balcony}`;
}

export async function mountSunStudy(section: HTMLElement): Promise<void> {
  const stage = section.querySelector<HTMLElement>('[data-sun-stage]');
  let canvas = section.querySelector<HTMLCanvasElement>('[data-sun-canvas]');
  const controls = section.querySelector<HTMLElement>('[data-sun-controls]');
  const hourInput = section.querySelector<HTMLInputElement>('[data-sun-hour]');
  const readout = section.querySelector<HTMLOutputElement>('[data-sun-readout]');
  const status = section.querySelector<HTMLElement>('[data-sun-status]');
  const floors = section.querySelector<HTMLSelectElement>('[data-sun-floor]');
  const windToggle = section.querySelector<HTMLButtonElement>('[data-wind-toggle]');
  const windSeason = section.querySelector<HTMLSelectElement>('[data-wind-season]');
  const windArrow = section.querySelector<SVGElement>('[data-wind-arrow]');
  const windSummary = section.querySelector<HTMLElement>('[data-wind-summary]');
  if (!stage || !canvas || !controls || !hourInput || !readout || !status || !floors) return;

  const date = () =>
    section.querySelector<HTMLInputElement>('input[name="sun-date"]:checked')?.value ?? 'jun';
  let activeWindSeason: WindSeasonKey = DATE_TO_WIND[date()] ?? 'outonoInverno';
  let windEnabled = false;
  let scene: SunScene | null = null;

  const syncWindUi = () => {
    const info = predio.ventos[activeWindSeason];
    if (windSeason && windSeason.value !== activeWindSeason) {
      windSeason.value = activeWindSeason;
    }
    if (windArrow) {
      windArrow.setAttribute('transform', `rotate(${info.azimute} 48 48)`);
    }
    if (windSummary) {
      windSummary.textContent = `${info.estacao} · ${info.direcao} (${info.azimute}°) · ${info.velocidadeKmH} km/h — ${info.resumo}`;
    }
    scene?.setWind({ enabled: windEnabled, azimuthDeg: info.azimute });
  };

  const update = () => {
    const hour = Number(hourInput.value);
    const text = describeSun(hour, DECLINATION[date()]);
    hourInput.setAttribute('aria-valuetext', formatHour(hour));
    readout.value = text;
    return hour;
  };

  // Controles valem mesmo sem GPU: a frase do readout sai do mesmo cálculo da tabela.
  controls.hidden = false;
  if (windSeason) windSeason.closest('label')!.hidden = false;
  update();
  syncWindUi();

  windSeason?.addEventListener('change', () => {
    const next = windSeason.value as WindSeasonKey;
    if (!(next in predio.ventos)) return;
    activeWindSeason = next;
    const targetDate = WIND_TO_DATE[next];
    const radio = section.querySelector<HTMLInputElement>(
      `input[name="sun-date"][value="${targetDate}"]`,
    );
    if (radio && !radio.checked) {
      radio.checked = true;
      radio.dispatchEvent(new Event('input', { bubbles: true }));
    }
    syncWindUi();
  });

  let reason = '';
  const options = { instant: matchMedia('(prefers-reduced-motion: reduce)').matches };
  try {
    reason = (await webGpuUnavailableReason()) ?? '';
    const { createSunScene } = await import('./estate-sun-scene');
    try {
      scene = await createSunScene(canvas, MODEL_URL, reason !== '', options);
    } catch (error) {
      if (reason) throw error;
      reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
      // Um contexto webgpu recusado prende o canvas: o WebGL2 abre num canvas novo.
      const fresh = canvas.cloneNode() as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
      scene = await createSunScene(canvas, MODEL_URL, true, options);
    }
  } catch (error) {
    const why = error instanceof Error ? error.message : 'falha';
    reportBackend('poster', why);
    status.textContent = `O estudo ficou no quadro estático (${why}).`;
    return;
  }

  let frame = 0;
  const draw = () => {
    frame = 0;
    scene?.setSun(sunDirection(update(), DECLINATION[date()]!));
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  canvas.hidden = false;
  scene.resize();
  draw();
  floors.closest('label')!.hidden = false;
  if (windToggle) {
    windToggle.hidden = false;
    windToggle.addEventListener('click', () => {
      windEnabled = !windEnabled;
      windToggle.setAttribute('aria-pressed', String(windEnabled));
      syncWindUi();
      const info = predio.ventos[activeWindSeason];
      status.textContent = windEnabled
        ? `Ventos predominantes ativados (${info.direcao}, ${info.azimute}°).`
        : 'Ventos predominantes ocultados.';
    });
  }
  syncWindUi();
  // O canvas entra por cima do pôster no mesmo enquadramento e aparece aos poucos (CSS).
  stage.dataset.backend = scene.backend;
  reportBackend(scene.backend, reason);
  status.textContent = `Estudo de luz aberto em ${scene.backend}.`;
  section.addEventListener('input', (event) => {
    const target = event.target as HTMLElement | null;
    if (target === floors || target === windSeason) return;
    if (target instanceof HTMLInputElement && target.name === 'sun-date') {
      activeWindSeason = DATE_TO_WIND[target.value] ?? 'outonoInverno';
      syncWindUi();
    }
    request();
  });
  floors.addEventListener('change', () => {
    const level = Number(floors.value);
    scene?.open(level);
    stage.dataset.floor = floors.value;
    status.textContent = level
      ? `${floors.selectedOptions[0]!.text} aberto. A sombra dos andares de cima continua valendo.`
      : 'Prédio fechado.';
  });
  new ResizeObserver(() => scene?.resize()).observe(canvas);
  new IntersectionObserver(
    (entries) => {
      const visible = entries.some((entry) => entry.isIntersecting);
      scene?.setRunning(visible);
    },
    { threshold: 0.05 },
  ).observe(stage);
}
