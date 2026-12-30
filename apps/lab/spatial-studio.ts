import {
  createWebGLRenderer,
  type SpatialLightingId,
  type SpatialMaterialId,
  type SpatialSceneId,
  type SpatialShadingId,
  type SpatialWebGLRenderer,
} from './webgl-studio';
import type { SpatialThreeRenderer } from './spatial-three';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';

type EngineMode = 'three' | 'webgl' | 'canvas2d';
type Point3 = [number, number, number];

interface Face2D {
  points: Point3[];
  normal: Point3;
  baseHue: number;
  baseSat: number;
  baseLight: number;
  alpha: number;
  emissive: number;
}

const STAGE_WIDTH = 640;
const STAGE_HEIGHT = 360;
const DEFAULTS = {
  angle: 28,
  pitch: 14,
  lens: 420,
  light: -55,
};

function rotate3([x, y, z]: Point3, pitch: number, yaw: number): Point3 {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);

  const vertical = y * cp - z * sp;
  const depth = y * sp + z * cp;
  return [x * cy + depth * sy, vertical, -x * sy + depth * cy];
}

function createRingFaces2D(radius: number, tube: number, pitch: number, yaw: number): Face2D[] {
  const faces: Face2D[] = [];
  const majorSteps = 32;
  const minorSteps = 10;

  const torusPoint = (u: number, v: number) => {
    const r = radius + tube * Math.cos(v);
    const local: Point3 = [r * Math.cos(u), tube * Math.sin(v), r * Math.sin(u)];
    const normal: Point3 = [Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)];
    return {
      point: rotate3(local, pitch, yaw),
      normal: rotate3(normal, pitch, yaw),
    };
  };

  for (let i = 0; i < majorSteps; i++) {
    const u1 = (i / majorSteps) * Math.PI * 2;
    const u2 = ((i + 1) / majorSteps) * Math.PI * 2;

    for (let j = 0; j < minorSteps; j++) {
      const v1 = (j / minorSteps) * Math.PI * 2;
      const v2 = ((j + 1) / minorSteps) * Math.PI * 2;
      const mid = torusPoint((u1 + u2) / 2, (v1 + v2) / 2);

      faces.push({
        points: [
          torusPoint(u1, v1).point,
          torusPoint(u2, v1).point,
          torusPoint(u2, v2).point,
          torusPoint(u1, v2).point,
        ],
        normal: mid.normal,
        baseHue: 46,
        baseSat: 91,
        baseLight: 24,
        alpha: 1,
        emissive: 0,
      });
    }
  }

  return faces;
}

function createLatheFaces2D(
  profile: Array<[number, number]>,
  segments: number,
  baseHue: number,
  baseSat: number,
  baseLight: number,
  alpha: number,
  emissive: number,
): Face2D[] {
  const faces: Face2D[] = [];

  for (let r = 0; r < profile.length - 1; r++) {
    const [r1, y1] = profile[r];
    const [r2, y2] = profile[r + 1];
    const dr = r2 - r1;
    const dy = y2 - y1;
    const len = Math.hypot(dr, dy) || 1;
    const nr = dy / len;
    const ny = -dr / len;

    for (let s = 0; s < segments; s++) {
      const t1 = (s / segments) * Math.PI * 2;
      const t2 = ((s + 1) / segments) * Math.PI * 2;
      const tm = (t1 + t2) / 2;

      faces.push({
        points: [
          [r1 * Math.cos(t1), y1, r1 * Math.sin(t1)],
          [r1 * Math.cos(t2), y1, r1 * Math.sin(t2)],
          [r2 * Math.cos(t2), y2, r2 * Math.sin(t2)],
          [r2 * Math.cos(t1), y2, r2 * Math.sin(t1)],
        ],
        normal: [nr * Math.cos(tm), ny, nr * Math.sin(tm)],
        baseHue,
        baseSat,
        baseLight,
        alpha,
        emissive,
      });
    }
  }

  return faces;
}

function createLampFaces2D(material: SpatialMaterialId): Face2D[] {
  const scale = 96;
  const baseProfile: Array<[number, number]> = [
    [0, 1.04 * scale],
    [0.55 * scale, 1.04 * scale],
    [0.55 * scale, 0.41 * scale],
    [0, 0.41 * scale],
  ];
  const diffuserProfile: Array<[number, number]> = [
    [0, 0.42 * scale],
    [0.24 * scale, 0.42 * scale],
    [0.24 * scale, -0.24 * scale],
    [0, -0.26 * scale],
  ];
  const domeProfile: Array<[number, number]> = [
    [0.48 * scale, 0.4 * scale],
    [0.71 * scale, 0.24 * scale],
    [0.75 * scale, 0],
    [0.71 * scale, -0.26 * scale],
    [0.46 * scale, -0.49 * scale],
    [0, -0.51 * scale],
  ];

  // Note: Canvas 2D Y points downward, so y values are inverted relative to WebGL Y-up
  const domeAlpha = material === 'matte' ? 0.85 : material === 'glass' ? 0.42 : 0.52;

  return [
    ...createLatheFaces2D(baseProfile, 24, 90, 6, 18, 1, 0),
    ...createLatheFaces2D(diffuserProfile, 18, 42, 95, 58, 1, 24),
    ...createLatheFaces2D(domeProfile, 24, 32, 82, 34, domeAlpha, 8),
  ];
}

function drawCanvas2D(
  context: CanvasRenderingContext2D,
  scene: SpatialSceneId,
  yawDeg: number,
  pitchDeg: number,
  focal: number,
  lightPercent: number,
  material: SpatialMaterialId,
  lighting: SpatialLightingId,
  shading: SpatialShadingId,
) {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = -(pitchDeg * Math.PI) / 180;
  const lightX = lightPercent / 125;
  const metallic = material === 'metal';
  const glass = material === 'glass';

  const halo = context.createRadialGradient(
    STAGE_WIDTH * 0.5 + lightX * 70,
    145,
    12,
    STAGE_WIDTH / 2,
    STAGE_HEIGHT / 2,
    290,
  );
  halo.addColorStop(
    0,
    lighting === 'cool-rim' ? '#173046' : scene === 'lamp' ? '#412e0f' : '#38320f',
  );
  halo.addColorStop(1, '#111209');
  context.fillStyle = halo;
  context.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

  const rawFaces =
    scene === 'lamp'
      ? createLampFaces2D(material)
      : [
          ...createRingFaces2D(116, 10, 0.24, -0.58),
          ...createRingFaces2D(90, 9, 1.04, 0.86),
          ...createRingFaces2D(65, 8, -0.82, -0.87),
        ];

  const cameraZ = scene === 'lamp' ? 405 : 350;
  const faces = rawFaces
    .map((face) => {
      const world = face.points.map((point) => rotate3(point, pitch, yaw));
      const depth = world.reduce((sum, point) => sum + point[2], 0) / world.length;
      return {
        ...face,
        world,
        depth,
        normal: rotate3(face.normal, pitch, yaw),
      };
    })
    .sort((left, right) => right.depth - left.depth);

  for (const face of faces) {
    const [nx, ny, nz] = face.normal;
    const incidence = Math.min(1, Math.max(0, nx * lightX - ny * 0.42 - nz * 0.68));
    const shine = metallic || glass ? Math.pow(incidence, 6) * (glass ? 22 : 13) : 0;
    const lightness = Math.min(
      94,
      face.baseLight + face.emissive + incidence * (metallic ? 40 : 44) + shine,
    );

    const projected = face.world.map(([x, y, z]): [number, number] => {
      const perspective = focal / Math.max(80, cameraZ + z);
      return [STAGE_WIDTH / 2 + x * perspective, STAGE_HEIGHT / 2 + y * perspective];
    });

    context.beginPath();
    projected.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();

    if (shading === 'wireframe') {
      context.fillStyle = '#13150e';
      context.fill();
      context.strokeStyle = '#fdda0d';
      context.lineWidth = 0.75;
      context.stroke();
    } else if (shading === 'normals') {
      const r = Math.round((nx * 0.5 + 0.5) * 255);
      const g = Math.round((-ny * 0.5 + 0.5) * 255);
      const b = Math.round((-nz * 0.5 + 0.5) * 255);
      context.fillStyle = `rgb(${r} ${g} ${b})`;
      context.fill();
    } else {
      const alpha = scene === 'rings' && glass ? 0.55 + incidence * 0.25 : face.alpha;
      const hue = lighting === 'cool-rim' && scene === 'rings' ? 202 : face.baseHue;
      context.fillStyle = `hsla(${hue} ${face.baseSat}% ${lightness}% / ${alpha})`;
      context.fill();
    }
  }
}

export function mountSpatial(section: HTMLElement) {
  const stage = section.querySelector<HTMLElement>('.spatial-stage');
  const fallback = section.querySelector<HTMLElement>('.experiment__fallback');
  const glCanvas = section.querySelector<HTMLCanvasElement>('#spatial-webgl-canvas');
  let threeCanvas = section.querySelector<HTMLCanvasElement>('#spatial-three-canvas');
  const canvas2d = section.querySelector<HTMLCanvasElement>('#spatial-canvas');
  const sceneSelect = section.querySelector<HTMLSelectElement>('#spatial-scene');
  const engineSelect = section.querySelector<HTMLSelectElement>('#spatial-engine');
  const angleInput = section.querySelector<HTMLInputElement>('#spatial-angle');
  const pitchInput = section.querySelector<HTMLInputElement>('#spatial-pitch');
  const lensInput = section.querySelector<HTMLInputElement>('#spatial-lens');
  const lightInput = section.querySelector<HTMLInputElement>('#spatial-light');
  const materialSelect = section.querySelector<HTMLSelectElement>('#spatial-material');
  const lightingSelect = section.querySelector<HTMLSelectElement>('#spatial-lighting');
  const shadingSelect = section.querySelector<HTMLSelectElement>('#spatial-shading');
  const exportBtn = section.querySelector<HTMLButtonElement>('#spatial-export-png');
  const orbitBtn = section.querySelector<HTMLButtonElement>('#spatial-orbit');
  const resetBtn = section.querySelector<HTMLButtonElement>('#spatial-reset');
  const statusEl = section.querySelector<HTMLElement>('#spatial-status');

  if (
    !stage ||
    !glCanvas ||
    !canvas2d ||
    !sceneSelect ||
    !engineSelect ||
    !angleInput ||
    !pitchInput ||
    !lensInput ||
    !lightInput ||
    !materialSelect
  ) {
    return;
  }

  const context2d = canvas2d.getContext('2d');
  const renderer: SpatialWebGLRenderer | null = createWebGLRenderer(glCanvas);
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Motor escolhido. O padrão é o Three.js (PBR e sombras), baixado quando a seção aparece;
  // até ele chegar, ou se falhar, o GLSL puro desenha (e o Canvas 2D sem WebGL).
  let engine: EngineMode = renderer ? 'three' : 'canvas2d';
  if (!renderer) {
    for (const value of ['three', 'webgl']) {
      const option = engineSelect.querySelector<HTMLOptionElement>(`option[value="${value}"]`);
      if (option) option.disabled = true;
    }
  }
  engineSelect.value = engine;
  let three: SpatialThreeRenderer | null = null;
  let threeState: 'idle' | 'loading' | 'ready' | 'failed' = threeCanvas ? 'idle' : 'failed';
  let threeNote = '';
  const glReady = () => renderer !== null && !renderer.isContextLost();
  const activeEngine = (): EngineMode => {
    if (engine === 'three' && three) return 'three';
    if (engine !== 'canvas2d' && glReady()) return 'webgl';
    return 'canvas2d';
  };

  let orbiting = false;
  let inViewport = true;
  let rafId = 0;
  let lastFrameTime = 0;
  let activePointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartYaw = DEFAULTS.angle;
  let dragStartPitch = DEFAULTS.pitch;

  const syncStageAccessibility = () => {
    const scene = sceneSelect.value as SpatialSceneId;
    stage.setAttribute(
      'aria-label',
      scene === 'lamp'
        ? 'Luminária Luz de estúdio em 3D com cúpula de vidro âmbar, difusor quente e base grafite'
        : 'Três anéis dourados inclinados em 3D com iluminação lateral e perspectiva',
    );
  };

  const syncCanvasResolution = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(STAGE_WIDTH, Math.round(stage.clientWidth * dpr));
    const height = Math.max(STAGE_HEIGHT, Math.round(stage.clientHeight * dpr));
    renderer?.resize(width, height);
    if (threeCanvas) {
      // Mexer no tamanho apaga o quadro e espera a GPU: só quando mudou.
      if (threeCanvas.width === width && threeCanvas.height === height) return;
      threeCanvas.width = width;
      threeCanvas.height = height;
    }
    three?.resize(width, height);
  };

  const syncActiveCanvas = () => {
    if (engine === 'webgl' && !glReady()) {
      engine = 'canvas2d';
      engineSelect.value = 'canvas2d';
    }
    const active = activeEngine();

    if (fallback) fallback.hidden = true;
    glCanvas.hidden = active !== 'webgl';
    canvas2d.hidden = active !== 'canvas2d';
    if (threeCanvas) threeCanvas.hidden = active !== 'three';
    stage.dataset.interactive = '';
    stage.dataset.engine = active;
    // Estado da troca do GLSL pelo Three.js (idle, loading, ready ou failed; off se outro motor
    // foi escolhido): a regressão visual espera essa troca terminar antes de capturar.
    stage.dataset.three = engine === 'three' ? threeState : 'off';

    if (statusEl) {
      const glLabel = renderer?.mode === 'webgl2' ? 'WebGL2 + GLSL' : 'WebGL + GLSL';
      const apiLabel =
        active === 'three'
          ? `Three.js PBR em ${three?.backend ?? 'WebGL2'}${threeNote}`
          : active === 'webgl'
            ? engine === 'three' && threeState === 'loading'
              ? `${glLabel} (carregando o Three.js)`
              : glLabel
            : 'Canvas 2D (fallback)';
      const sceneLabel = sceneSelect.value === 'lamp' ? 'Luz de estúdio' : 'Escultura de anéis';
      const motionNote = reducedMotionQuery.matches
        ? ' Movimento reduzido ativo.'
        : orbiting
          ? ' Órbita suave ativa.'
          : '';
      statusEl.textContent = `${apiLabel} · ${sceneLabel} · Rotação ${Math.round(angleInput.valueAsNumber)}° · Inclinação ${Math.round(pitchInput.valueAsNumber)}°.${motionNote}`;
    }
  };

  const describeAngle = (degrees: number) =>
    `${degrees} ${Math.abs(degrees) === 1 ? 'grau' : 'graus'}`;

  const readParams = () => ({
    scene: (sceneSelect.value === 'lamp' ? 'lamp' : 'rings') as SpatialSceneId,
    yawDeg: angleInput.valueAsNumber,
    pitchDeg: pitchInput.valueAsNumber,
    focal: lensInput.valueAsNumber,
    lightX: lightInput.valueAsNumber / 85,
    material: (materialSelect.value || 'metal') as SpatialMaterialId,
    lighting: (lightingSelect?.value || 'amber') as SpatialLightingId,
    shading: (shadingSelect?.value || 'shaded') as SpatialShadingId,
  });

  const renderFrame = () => {
    const params = readParams();
    const { scene, material, lighting, shading, yawDeg, pitchDeg, focal } = params;
    const lightPercent = lightInput.valueAsNumber;

    angleInput.setAttribute('aria-valuetext', describeAngle(yawDeg));
    pitchInput.setAttribute('aria-valuetext', describeAngle(pitchDeg));
    const fieldOfView = Math.round((2 * Math.atan(180 / focal) * 180) / Math.PI);
    lensInput.setAttribute(
      'aria-valuetext',
      `${focal}, campo vertical de ${describeAngle(fieldOfView)}`,
    );
    const direction = lightPercent < 0 ? 'à esquerda' : 'à direita';
    lightInput.setAttribute(
      'aria-valuetext',
      lightPercent === 0 ? 'Centralizada' : `${Math.abs(lightPercent)}% ${direction}`,
    );

    syncActiveCanvas();
    const active = activeEngine();

    if (active === 'three' && three) {
      three.render(params);
      return;
    }

    if (active === 'webgl' && renderer) {
      renderer.render(params);
      return;
    }

    if (context2d) {
      drawCanvas2D(
        context2d,
        scene,
        yawDeg,
        pitchDeg,
        focal,
        lightPercent,
        material,
        lighting,
        shading,
      );
    }
  };

  const stopOrbit = () => {
    orbiting = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (orbitBtn) {
      orbitBtn.setAttribute('aria-pressed', 'false');
    }
  };

  const stepOrbit = (now: number) => {
    if (!orbiting || !inViewport || reducedMotionQuery.matches) {
      rafId = 0;
      return;
    }

    if (lastFrameTime === 0) lastFrameTime = now;
    const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    const nextAngle = (angleInput.valueAsNumber + dt * 24) % 360;
    angleInput.value = String(Math.round(nextAngle));
    renderFrame();
    rafId = requestAnimationFrame(stepOrbit);
  };

  const startOrbit = () => {
    if (reducedMotionQuery.matches) {
      stopOrbit();
      renderFrame();
      return;
    }
    orbiting = true;
    lastFrameTime = 0;
    if (orbitBtn) {
      orbitBtn.setAttribute('aria-pressed', 'true');
    }
    if (inViewport && !rafId) {
      rafId = requestAnimationFrame(stepOrbit);
    }
    renderFrame();
  };

  const syncReducedMotion = () => {
    if (!orbitBtn) return;
    orbitBtn.disabled = reducedMotionQuery.matches;
    if (reducedMotionQuery.matches) {
      stopOrbit();
    }
    renderFrame();
  };

  const resizeObserver = new ResizeObserver(() => {
    syncCanvasResolution();
    renderFrame();
  });
  resizeObserver.observe(stage);

  const loadThree = async () => {
    if (threeState !== 'idle' || !threeCanvas) return;
    threeState = 'loading';
    renderFrame();
    try {
      let reason = (await webGpuUnavailableReason()) ?? '';
      const { createSpatialThree } = await import('./spatial-three');
      let next: SpatialThreeRenderer;
      try {
        next = await createSpatialThree(threeCanvas, reason !== '');
        threeNote = reason ? ` (WebGPU indisponível: ${reason})` : '';
      } catch (error) {
        if (reason) throw error;
        // O canvas já tem contexto webgpu: um canvas novo recebe o WebGL2.
        const fresh = threeCanvas.cloneNode() as HTMLCanvasElement;
        threeCanvas.replaceWith(fresh);
        threeCanvas = fresh;
        next = await createSpatialThree(threeCanvas, true);
        reason = error instanceof Error ? error.message : 'erro';
        threeNote = ` (WebGPU recusado: ${reason})`;
      }
      // O motor GLSL segue na tela até o primeiro quadro do Three.js ficar pronto.
      const { width, height } = threeCanvas;
      await next.prepare(readParams());
      // O palco mudou de tamanho durante o preparo?
      if (threeCanvas.width !== width || threeCanvas.height !== height) {
        next.resize(threeCanvas.width, threeCanvas.height);
      }
      three = next;
      threeState = 'ready';
      reportBackend(next.backend, reason);
      syncCanvasResolution();
    } catch (error) {
      three = null;
      threeState = 'failed';
      reportBackend(
        glReady() ? 'WebGL2' : 'poster',
        error instanceof Error ? error.message : 'erro',
      );
      const option = engineSelect.querySelector<HTMLOptionElement>('option[value="three"]');
      if (option) option.disabled = true;
      if (engine === 'three') {
        engine = glReady() ? 'webgl' : 'canvas2d';
        engineSelect.value = engine;
      }
      renderFrame();
      if (statusEl) {
        statusEl.textContent = `Three.js indisponível (${error instanceof Error ? error.message : 'erro'}); seguindo em ${engine === 'webgl' ? 'WebGL + GLSL' : 'Canvas 2D'}.`;
      }
      return;
    }
    renderFrame();
  };

  const visibilityObserver = new IntersectionObserver(
    (entries) => {
      const visible = entries.some((entry) => entry.isIntersecting);
      inViewport = visible;
      if (visible && engine === 'three') void loadThree();
      if (visible && orbiting && !reducedMotionQuery.matches && !rafId) {
        lastFrameTime = 0;
        rafId = requestAnimationFrame(stepOrbit);
      } else if (!visible && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    { threshold: 0.05 },
  );
  visibilityObserver.observe(section);

  const onControlChange = () => {
    syncStageAccessibility();
    renderFrame();
  };

  sceneSelect.addEventListener('change', onControlChange);
  engineSelect.addEventListener('change', () => {
    const value = engineSelect.value as EngineMode;
    engine = value === 'canvas2d' || !renderer ? 'canvas2d' : value;
    if (engine === 'three') void loadThree();
    renderFrame();
  });
  materialSelect.addEventListener('change', renderFrame);
  lightingSelect?.addEventListener('change', renderFrame);
  shadingSelect?.addEventListener('change', renderFrame);

  exportBtn?.addEventListener('click', async () => {
    renderFrame();
    const scene = sceneSelect.value === 'lamp' ? 'lamp' : 'rings';
    const lighting = (lightingSelect?.value || 'amber') as SpatialLightingId;
    const shading = (shadingSelect?.value || 'shaded') as SpatialShadingId;
    let frame: { url: string; width: number; height: number };
    if (activeEngine() === 'three' && three) {
      frame = await three.exportPng({
        scene,
        yawDeg: angleInput.valueAsNumber,
        pitchDeg: pitchInput.valueAsNumber,
        focal: lensInput.valueAsNumber,
        lightX: lightInput.valueAsNumber / 85,
        material: (materialSelect.value || 'metal') as SpatialMaterialId,
        lighting,
        shading,
      });
    } else {
      const activeCanvas = activeEngine() === 'webgl' ? glCanvas : canvas2d;
      frame = {
        url: activeCanvas.toDataURL('image/png'),
        width: activeCanvas.width,
        height: activeCanvas.height,
      };
    }
    const a = document.createElement('a');
    a.href = frame.url;
    a.download = `cafeina-spatial-${scene}-${lighting}-${shading}.png`;
    a.click();
    if (statusEl) {
      statusEl.textContent = `Frame PNG capturado (${frame.width}×${frame.height}) · ${lighting} / ${shading}.`;
    }
  });

  for (const input of [angleInput, pitchInput, lensInput, lightInput]) {
    input.addEventListener('input', () => {
      if (input === angleInput || input === pitchInput) {
        if (orbiting) stopOrbit();
      }
      renderFrame();
    });
  }

  orbitBtn?.addEventListener('click', () => {
    if (orbiting) {
      stopOrbit();
      renderFrame();
    } else {
      startOrbit();
    }
  });

  resetBtn?.addEventListener('click', () => {
    stopOrbit();
    angleInput.value = String(DEFAULTS.angle);
    pitchInput.value = String(DEFAULTS.pitch);
    lensInput.value = String(DEFAULTS.lens);
    lightInput.value = String(DEFAULTS.light);
    renderFrame();
  });

  // Pointer Events API drag-to-orbit
  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    activePointerId = event.pointerId;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragStartYaw = angleInput.valueAsNumber;
    dragStartPitch = pitchInput.valueAsNumber;
    stage.dataset.dragging = 'true';
    stage.setPointerCapture(event.pointerId);
    if (orbiting) stopOrbit();
  });

  stage.addEventListener('pointermove', (event) => {
    if (activePointerId !== event.pointerId) return;
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    const nextYaw = (((dragStartYaw + dx * 0.45) % 360) + 360) % 360;
    const nextPitch = Math.max(-55, Math.min(55, dragStartPitch + dy * 0.3));
    angleInput.value = String(Math.round(nextYaw));
    pitchInput.value = String(Math.round(nextPitch));
    renderFrame();
  });

  const endDrag = (event: PointerEvent) => {
    if (activePointerId !== event.pointerId) return;
    activePointerId = null;
    delete stage.dataset.dragging;
    if (stage.hasPointerCapture(event.pointerId)) {
      stage.releasePointerCapture(event.pointerId);
    }
  };

  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  glCanvas.addEventListener('webglcontextlost', () => {
    if (engine === 'webgl') {
      engine = 'canvas2d';
      engineSelect.value = 'canvas2d';
    }
    renderFrame();
  });

  reducedMotionQuery.addEventListener('change', syncReducedMotion);

  syncStageAccessibility();
  syncCanvasResolution();
  syncReducedMotion();
}
