/**
 * Narrativa de rolagem do /lab/film/ (2.9 / #73). A rolagem nativa conduz uma timeline GSAP
 * (ScrollTrigger com scrub) que interpola câmera, luz e acabamento entre as cenas do roteiro em
 * scroll-narrative-shots.json, a mesma fonte das câmeras do storyboard renderizado no Blender.
 *
 * Sem JavaScript ou com prefers-reduced-motion fica o storyboard (quadro + texto por cena).
 * Com movimento permitido, o palco fixo mostra primeiro os quadros do storyboard e, assim que o
 * Three.js e o glTF chegam (pré-carregados quando a seção se aproxima), a cena 3D por cima.
 */
import shotsFile from './scroll-narrative-shots.json';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import type { ClassicFinishId as FinishId, ProductScene } from './product-3d-scene';

interface Shot {
  id: string;
  azimuth: number;
  elevation: number;
  zoom: number;
  key: number;
  rim: number;
  wire: boolean;
  finish: FinishId;
  panX: number;
}

const SHOTS = shotsFile.shots as Shot[];
const MODEL_URL = new URL('./media/caneca.glb', import.meta.url).href;
const FINISH_ORDER: FinishId[] = ['grafite', 'amarelo', 'branco'];

type Gsap = typeof import('gsap').gsap;
type ScrollTriggerType = typeof import('gsap/ScrollTrigger').ScrollTrigger;

export function mountScrollNarrative(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const stage = $<HTMLElement>('#nv-stage');
  const frame = $<HTMLImageElement>('#nv-frame');
  const canvas = $<HTMLCanvasElement>('#nv-canvas');
  const word = $<HTMLElement>('#nv-word');
  const statusEl = $<HTMLElement>('#nv-status');
  const scenes = Array.from(section.querySelectorAll<HTMLElement>('.narrative__scene'));
  const links = Array.from(section.querySelectorAll<HTMLAnchorElement>('.narrative__index a'));
  if (!stage || !frame || !canvas || !word || !statusEl || scenes.length !== SHOTS.length) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let gsap: Gsap | null = null;
  let ScrollTrigger: ScrollTriggerType | null = null;
  let triggers: { kill(): void }[] = [];
  let scene3d: ProductScene | null = null;
  let loading3d: Promise<void> | null = null;
  let active = -1;
  // Estado interpolado pela timeline; o índice de acabamento mistura vizinhos de FINISH_ORDER.
  const cam = {
    azimuth: SHOTS[0]!.azimuth,
    elevation: SHOTS[0]!.elevation,
    zoom: SHOTS[0]!.zoom,
    panX: SHOTS[0]!.panX,
    key: SHOTS[0]!.key,
    rim: SHOTS[0]!.rim,
    wire: SHOTS[0]!.wire ? 1 : 0,
    finish: FINISH_ORDER.indexOf(SHOTS[0]!.finish),
  };

  const setStatus = (text: string) => {
    statusEl.textContent = text;
  };

  const apply = () => {
    if (!scene3d) return;
    scene3d.setView({
      azimuth: cam.azimuth,
      elevation: cam.elevation,
      zoom: cam.zoom,
      panX: cam.panX,
    });
    scene3d.setLighting(cam.key, cam.rim);
    scene3d.setWireframe(cam.wire > 0.5);
    const base = Math.min(Math.floor(cam.finish), FINISH_ORDER.length - 2);
    scene3d.blendFinish(FINISH_ORDER[base]!, FINISH_ORDER[base + 1]!, cam.finish - base);
  };

  const activate = (index: number) => {
    if (index === active) return;
    active = index;
    const shot = SHOTS[index]!;
    const scene = scenes[index]!;
    section.dataset.scene = shot.id;
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });
    frame.src = scene.querySelector('img')?.src ?? frame.src;
    // Pré-carrega o quadro da próxima cena enquanto esta está na tela.
    const next = scenes[index + 1]?.querySelector('img')?.src;
    if (next) new Image().src = next;
    word.textContent = scene.dataset.word ?? '';
    gsap?.fromTo(
      word,
      { yPercent: 60, opacity: 0, letterSpacing: '0.25em' },
      { yPercent: 0, opacity: 1, letterSpacing: '0em', duration: 0.7, ease: 'power3.out' },
    );
  };

  const load3d = () => {
    loading3d ??= (async () => {
      try {
        let reason = (await webGpuUnavailableReason()) ?? '';
        const { createProductScene } = await import('./product-3d-scene');
        let view = canvas;
        try {
          scene3d = await createProductScene(canvas, MODEL_URL, reason !== '', { wireframe: true });
        } catch (error) {
          if (reason) throw error;
          reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
          const fresh = canvas.cloneNode() as HTMLCanvasElement;
          canvas.replaceWith(fresh);
          view = fresh;
          scene3d = await createProductScene(fresh, MODEL_URL, true, { wireframe: true });
        }
        if (section.dataset.mode !== 'film') {
          scene3d.dispose();
          scene3d = null;
          return;
        }
        // Só aparece com o primeiro quadro pronto na GPU: antes disso, um clique esperaria por ele.
        view.hidden = false;
        scene3d.resize();
        stage.dataset.backend = scene3d.backend;
        reportBackend(scene3d.backend, reason);
        // O canvas é transparente: com o 3D ativo, o quadro do storyboard sai de trás dele.
        frame.hidden = true;
        apply();
        setStatus(`Câmera 3D guiada pela rolagem em ${scene3d.backend}.`);
      } catch (error) {
        reportBackend('poster', error instanceof Error ? error.message : '');
        stage.querySelector('canvas')?.setAttribute('hidden', '');
        frame.hidden = false;
        stage.dataset.backend = 'storyboard';
        setStatus('Câmera 3D indisponível: o palco segue com os quadros do storyboard.');
      }
    })();
    return loading3d;
  };

  const enterFilm = async () => {
    if (!gsap) {
      const [gsapModule, triggerModule] = await Promise.all([
        import('gsap'),
        import('gsap/ScrollTrigger'),
      ]);
      gsap = gsapModule.gsap;
      ScrollTrigger = triggerModule.ScrollTrigger;
      gsap.registerPlugin(ScrollTrigger);
    }
    if (reduced.matches || !ScrollTrigger) return;
    section.dataset.mode = 'film';
    stage.hidden = false;
    setStatus('Role para conduzir a câmera. Carregando a cena 3D…');

    // Uma tween por transição entre cenas; o scrub amarra a timeline à posição da rolagem.
    const timeline = gsap.timeline({ defaults: { ease: 'power1.inOut', duration: 1 } });
    SHOTS.slice(1).forEach((shot, i) => {
      timeline.to(
        cam,
        {
          azimuth: shot.azimuth,
          elevation: shot.elevation,
          zoom: shot.zoom,
          panX: shot.panX,
          key: shot.key,
          rim: shot.rim,
          wire: shot.wire ? 1 : 0,
          finish: FINISH_ORDER.indexOf(shot.finish),
          onUpdate: apply,
        },
        i,
      );
    });
    const first = scenes[0]!;
    const last = scenes[scenes.length - 1]!;
    triggers = [
      ScrollTrigger.create({
        animation: timeline,
        trigger: first,
        start: 'center center',
        endTrigger: last,
        end: 'center center',
        scrub: 0.6,
      }),
      ...scenes.map((scene, index) =>
        ScrollTrigger!.create({
          trigger: scene,
          start: 'top 60%',
          end: 'bottom 40%',
          onToggle: (self) => {
            if (self.isActive) activate(index);
          },
        }),
      ),
    ];
    activate(0);
    ScrollTrigger.refresh();
    void load3d();
  };

  const exitFilm = () => {
    triggers.forEach((trigger) => trigger.kill());
    triggers = [];
    delete section.dataset.mode;
    stage.hidden = true;
    scene3d?.dispose();
    scene3d = null;
    loading3d = null;
    const current = stage.querySelector('canvas');
    if (current) current.hidden = true;
    frame.hidden = false;
    setStatus('Movimento reduzido: storyboard estático com os quadros renderizados no Blender.');
  };

  // O índice também funciona sem JS (âncoras); aqui só leva o foco para a cena.
  links.forEach((link, index) =>
    link.addEventListener('click', () => {
      requestAnimationFrame(() => scenes[index]!.focus({ preventScroll: true }));
    }),
  );

  reduced.addEventListener('change', () => {
    if (reduced.matches) exitFilm();
    else void enterFilm();
  });
  if (reduced.matches) exitFilm();
  else void enterFilm();
}
