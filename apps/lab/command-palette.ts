import { publicHref } from './navigation';
import paletteCss from './command-palette.css?inline';
import { readToken } from '../../src/shared/token-values';

export type CmdCategory = 'all' | 'route' | 'experiment' | 'token' | 'snippet';

interface CmdItem {
  id: string;
  category: Exclude<CmdCategory, 'all'>;
  title: string;
  meta: string;
  keywords: string;
  href?: string;
  payload?: string;
  swatch?: string;
}

const ROUTES: CmdItem[] = [
  {
    id: 'r-home',
    category: 'route',
    title: 'Foundations (/)',
    meta: 'Identidade, tokens e componentes nativos',
    keywords: 'home foundations tokens',
    href: '/',
  },
  {
    id: 'r-lab',
    category: 'route',
    title: 'Creative Lab Hub (/lab/)',
    meta: 'Visão modular de todos os estúdios',
    keywords: 'hub lab modular',
    href: '/lab/',
  },
  {
    id: 'r-show',
    category: 'route',
    title: 'Showcase (/lab/showcase/)',
    meta: 'Showreel Hero & Galeria Horizontal FLIP',
    keywords: 'pilar a showreel showcase flip',
    href: '/lab/showcase/',
  },
  {
    id: 'r-int',
    category: 'route',
    title: 'Interaction & Sonic Lab (/lab/interaction/)',
    meta: 'Command Palette, Dock, Split & Web Audio',
    keywords: 'pilar b interaction dock split audio',
    href: '/lab/interaction/',
  },
  {
    id: 'r-html',
    category: 'route',
    title: 'HTML vivo (/lab/html-vivo/)',
    meta: 'Formulário HTML na tela de um computador 3D',
    keywords: 'html in canvas drawable three.js formulario caneca computador webgpu',
    href: '/lab/html-vivo/',
  },
  {
    id: 'r-laje',
    category: 'route',
    title: 'Laje em camadas (/lab/laje/)',
    meta: 'Laje pré-moldada em 3D com lista de materiais',
    keywords: 'laje pre-moldada premoldada trelicada vigota lajota eps concreto construcao obra 3d',
    href: '/lab/laje/',
  },
  {
    id: 'r-solar',
    category: 'route',
    title: 'Energia Solar 3D (/lab/solar/)',
    meta: 'Telhado fotovoltaico em 3D, payback 25 anos e proposta PDF',
    keywords: 'solar energia fotovoltaico painel telhado kwp payback pdf construcao 3d',
    href: '/lab/solar/',
  },
  {
    id: 'r-img',
    category: 'route',
    title: 'Photography & AI Imaging (/lab/imaging/)',
    meta: 'Portrait Studio · Personal Branding',
    keywords: 'portrait retrato personal branding outono profundo',
    href: '/lab/imaging/',
  },
  {
    id: 'r-film',
    category: 'route',
    title: 'Film & Cinematography (/lab/film/)',
    meta: 'Cinematography Studio · Luz de estúdio',
    keywords: 'film cinema filme luz estudio video rolagem',
    href: '/lab/film/',
  },
  {
    id: 'r-cinema',
    category: 'route',
    title: 'Cinema Studio (/lab/cinema/)',
    meta: 'Filmes autorais da Cafeína Dev',
    keywords: 'cinema filme curta recife',
    href: '/lab/cinema/',
  },
  {
    id: 'r-vfx',
    category: 'route',
    title: 'GLSL Shader & VFX Bench (/lab/vfx/)',
    meta: '4 shaders GLSL, Depth Parallax 2.5D & PNG 1080p',
    keywords: 'pilar c vfx glsl wgsl webgpu shader fbm bayer parallax',
    href: '/lab/vfx/',
  },
  {
    id: 'r-ai',
    category: 'route',
    title: 'AI Studio (/lab/ai-studio/)',
    meta: 'Prompt Matrix e Inspetor com lupa 2,5×',
    keywords: 'pilar d ia ai prompt imagegen nano banana veo lupa histograma',
    href: '/lab/ai-studio/',
  },
  {
    id: 'r-com',
    category: 'route',
    title: 'Commerce Studio B2B (/lab/commerce/)',
    meta: 'Escopo & Cotação, Simulador de ROI e Case Theater',
    keywords: 'pilar e commerce b2b cotacao orcamento roi lcp case whatsapp crm',
    href: '/lab/commerce/',
  },
  {
    id: 'r-estate',
    category: 'route',
    title: 'Real Estate (/lab/real-estate/)',
    meta: 'Busca com mapa de PE e ficha de imóvel com plantas e comparador',
    keywords: 'imovel imobiliaria ficha planta tipologia apartamento lancamento jairo rocha mapa',
    href: '/lab/real-estate/',
  },
  {
    id: 'r-spa',
    category: 'route',
    title: 'Spatial 3D Pro (/lab/spatial/)',
    meta: 'WebGL2 & shaders GLSL nativos',
    keywords: '3d webgl glsl aneis',
    href: '/lab/spatial/',
  },
  {
    id: 'r-brd',
    category: 'route',
    title: 'Brand & Motion (/lab/branding/)',
    meta: 'SVG Motion Branding & Piloto Industrial',
    keywords: 'svg bravo mega luiza moneta',
    href: '/lab/branding/',
  },
  {
    id: 'r-typ',
    category: 'route',
    title: 'Kinetic Typography (/lab/typography/)',
    meta: '11 tratamentos tipográficos editáveis',
    keywords: 'friends intl segmenter scramble blur reveal focus',
    href: '/lab/typography/',
  },
  {
    id: 'r-native',
    category: 'route',
    title: 'CSS nativo (/lab/native/)',
    meta: 'Cena 3D, container queries, oklch() e vidro líquido',
    keywords: 'css 3d perspective container has layer oklch glass scroll-driven',
    href: '/lab/native/',
  },
  {
    id: 'r-css',
    category: 'route',
    title: 'CSS Experimental (/lab/css/)',
    meta: '22 recursos modernos da CSS Platform',
    keywords: 'css anchor property if scope',
    href: '/lab/css/',
  },
  {
    id: 'r-aut',
    category: 'route',
    title: 'Creative Automation (/lab/automation/)',
    meta: 'Gerador paramétrico 4 formatos SVG/PNG',
    keywords: 'dtcg tokens svg png',
    href: '/lab/automation/',
  },
  {
    id: 'r-eng',
    category: 'route',
    title: 'Engineering (/engineering/)',
    meta: 'Orçamentos, WCAG e CLIs de qualidade',
    keywords: 'doctor lab:new budgets',
    href: '/engineering/',
  },
];

const EXPERIMENTS: CmdItem[] = [
  {
    id: 'e-agents',
    category: 'experiment',
    title: 'Página pronta para agentes de IA (#agentes)',
    meta: 'Um agente personaliza a caneca pelo WebMCP',
    keywords: 'webmcp mcp agente ia ferramentas caneca pedido chrome',
    href: '/lab/html-vivo/#agentes',
  },
  {
    id: 'e-native',
    category: 'experiment',
    title: 'Demos de CSS nativo (#css-nativo)',
    meta: 'Ângulo da cena, largura, cor e vidro ao vivo',
    keywords: 'css perspective container queries has layer property oklch glass stagger',
    href: '/lab/native/#css-nativo',
  },
  {
    id: 'e-matrix',
    category: 'experiment',
    title: 'Prompt & Art Direction Matrix (#prompt-matrix)',
    meta: 'JSON de câmera e luz, prompt, negativos e checklist',
    keywords: 'pilar d prompt json outono ambar industrial imagegen nano banana veo',
    href: '/lab/ai-studio/#prompt-matrix',
  },
  {
    id: 'e-inspector',
    category: 'experiment',
    title: 'Inspetor Multimodelo (#model-inspector)',
    meta: 'Lupa 2,5× e histograma de luminância',
    keywords: 'pilar d lupa histograma luminancia pele vidro metal',
    href: '/lab/ai-studio/#model-inspector',
  },
  {
    id: 'e-local-depth',
    category: 'experiment',
    title: 'Luz na sua foto (#local-depth)',
    meta: 'Profundidade calculada na sua GPU, sem enviar a imagem',
    keywords: 'pilar d ia local webgpu foto privacidade depth anything relighting',
    href: '/lab/ai-studio/#local-depth',
  },
  {
    id: 'e-estate-search',
    category: 'experiment',
    title: 'Busca com mapa (#real-estate-search)',
    meta: 'Filtros sem JavaScript e contagem por região de Pernambuco',
    keywords: 'imovel busca filtro mapa pernambuco recife agreste sertao litoral catalogo',
    href: '/lab/real-estate/#real-estate-search',
  },
  {
    id: 'e-estate-3d',
    category: 'experiment',
    title: 'Maquete 3D das plantas (#ficha-plantas)',
    meta: 'Three.js sob demanda a partir das medidas da planta SVG',
    keywords: 'imovel maquete 3d planta apartamento threejs comodo paredes',
    href: '/lab/real-estate/#ficha-plantas',
  },
  {
    id: 'e-estate-launch',
    category: 'experiment',
    title: 'Do mar à varanda (#lancamento)',
    meta: 'Narrativa de lançamento com a câmera na rolagem, só CSS',
    keywords: 'imovel lancamento narrativa rolagem scroll praia varanda css',
    href: '/lab/real-estate/#lancamento',
  },
  {
    id: 'e-estate-sun',
    category: 'experiment',
    title: 'Sol nas varandas (#estudo-de-luz)',
    meta: 'Prédio do Blender com sol por hora e data, aberto por andar',
    keywords: 'imovel insolacao sol varanda sombra blender threejs predio andar estudo de luz',
    href: '/lab/real-estate/#estudo-de-luz',
  },
  {
    id: 'e-quote',
    category: 'experiment',
    title: 'Configurador de Escopo (#scope-configurator)',
    meta: 'Cotação em tempo real com payload WhatsApp, e-mail ou CRM',
    keywords: 'pilar e cotacao escopo bravo mega whatsapp crm json',
    href: '/lab/commerce/#scope-configurator',
  },
  {
    id: 'e-roi',
    category: 'experiment',
    title: 'Simulador de ROI (#roi-simulator)',
    meta: 'LCP, TTFB e Slow 4G em SVG com tabela acessível',
    keywords: 'pilar e roi lcp ttfb 4g performance receita',
    href: '/lab/commerce/#roi-simulator',
  },
  {
    id: 'e-case',
    category: 'experiment',
    title: 'Case Theater (#case-theater)',
    meta: 'Desafio, arquitetura, prova, métricas e dialog comercial',
    keywords: 'pilar e case study theater dialog conversao',
    href: '/lab/commerce/#case-theater',
  },
  {
    id: 'e-vfx',
    category: 'experiment',
    title: 'WGSL & GLSL Shader Bench (#vfx-bench)',
    meta: 'WebGPU e WebGL2 lado a lado: FBM, Ribbed Glass, Bayer 8x8, Bloom + PNG 1080p',
    keywords: 'pilar c glsl wgsl webgpu shader png',
    href: '/lab/vfx/#vfx-bench',
  },
  {
    id: 'e-dp',
    category: 'experiment',
    title: 'Depth Parallax 2.5D (#depth-parallax)',
    meta: 'Deslocamento espacial em shader sobre fotografias',
    keywords: 'pilar c depth parallax 2.5d',
    href: '/lab/vfx/#depth-parallax',
  },
  {
    id: 'e-fluid',
    category: 'experiment',
    title: 'Fluido 2D WebGPU Compute (#fluid-sim)',
    meta: 'Simulação Navier-Stokes interativa em WGSL com exportação MP4',
    keywords: 'fluido navier-stokes webgpu compute wgsl fisica mp4',
    href: '/lab/vfx/#fluid-sim',
  },
  {
    id: 'e-depth-compose',
    category: 'experiment',
    title: 'Teste no seu ambiente (#teste-no-ambiente)',
    meta: 'Composição 3D com oclusão real por profundidade local',
    keywords: 'depth dinov2 oclusao ambiente 3d webgpu zero upload',
    href: '/lab/ai-studio/#teste-no-ambiente',
  },
  {
    id: 'e-sr',
    category: 'experiment',
    title: 'Showreel Hero (#showreel-hero)',
    meta: 'Cortina WAAPI + spotlight @property + grain SVG',
    keywords: 'pilar a showreel hero barlow',
    href: '/lab/showcase/#showreel-hero',
  },
  {
    id: 'e-reel',
    category: 'experiment',
    title: 'Galeria Horizontal Pinned (#editorial-reel)',
    meta: 'Trilho horizontal + View Transitions / FLIP',
    keywords: 'pilar a flip horizontal pinned',
    href: '/lab/showcase/#editorial-reel',
  },
  {
    id: 'e-cmd',
    category: 'experiment',
    title: 'Command Palette Universal (#command-palette)',
    meta: 'Atalho ⌘K sobre <dialog> nativo',
    keywords: 'pilar b dialog combobox busca',
    href: '/lab/interaction/#command-palette',
  },
  {
    id: 'e-dock',
    category: 'experiment',
    title: 'Dock Magnético (#magnetic-dock)',
    meta: 'CSS Anchor Positioning + mola WAAPI',
    keywords: 'pilar b dock anchor spring',
    href: '/lab/interaction/#magnetic-dock',
  },
  {
    id: 'e-split',
    category: 'experiment',
    title: 'Split Inspector (#split-inspector)',
    meta: 'Pointer Events com snap points 30/55/75%',
    keywords: 'pilar b drawer inspector',
    href: '/lab/interaction/#split-inspector',
  },
  {
    id: 'e-sonic',
    category: 'experiment',
    title: 'Sonic Lab Opt-In (#sonic-lab)',
    meta: 'Timbres curtos e som contínuo em AudioWorklet',
    keywords: 'pilar b audio som detent chime worklet continuo eletrico metal liquido',
    href: '/lab/interaction/#sonic-lab',
  },
  {
    id: 'e-mov',
    category: 'experiment',
    title: 'Motion Curves (#movimento)',
    meta: 'Comparativo linear vs spring() com rastro',
    keywords: 'curva spring linear',
    href: '/lab/#movimento',
  },
  {
    id: 'e-scr',
    category: 'experiment',
    title: 'Scroll Experiences (#scroll-experiences)',
    meta: 'Parallax sticky nativo em 60 fps',
    keywords: 'scroll parallax sticky',
    href: '/lab/#scroll-experiences',
  },
  {
    id: 'e-cod',
    category: 'experiment',
    title: 'Creative Coding (#creative-coding)',
    meta: 'Campo de partículas determinístico Canvas/SVG',
    keywords: 'seed particulas canvas svg',
    href: '/lab/#creative-coding',
  },
  {
    id: 'e-estate',
    category: 'experiment',
    title: 'Real Estate Studio',
    meta: 'Uma sala, dois usos',
    keywords: 'imóveis decoração sala escritório imobiliário',
    href: '/lab/imaging/#real-estate-studio',
  },
  {
    id: 'e-prt',
    category: 'experiment',
    title: 'Portrait Studio (#portrait-studio)',
    meta: 'Comparador bidirecional de retratos IA',
    keywords: 'portrait thiago antes depois',
    href: '/lab/imaging/#portrait-studio',
  },
  {
    id: 'e-cin',
    category: 'experiment',
    title: 'Cinematography Studio (#cinematography-studio)',
    meta: 'Luz de estúdio multimodelo + Scroll Video',
    keywords: 'veo nano banana luz estudio',
    href: '/lab/film/#cinematography-studio',
  },
  {
    id: 'e-reflexos',
    category: 'experiment',
    title: 'Reflexos (#cinema)',
    meta: 'Cinema Studio · Cine Aurora',
    keywords: 'poça reflexo água chuva aurora',
    href: '/lab/cinema/#cinema',
  },
  {
    id: 'e-rive-motion',
    category: 'experiment',
    title: 'Brand motion em Rive (#rive-motion)',
    meta: 'Abertura da marca: raio, pulso, descarga e logotipo',
    keywords: 'rive marca logo raio abertura vinheta',
    href: '/lab/branding/#rive-motion',
  },
  {
    id: 'e-ind',
    category: 'experiment',
    title: 'Industrial Pilot (#industrial-pilot)',
    meta: 'Bravo & Mega Equipamentos com Barlow Condensed',
    keywords: 'bravo mega container gerador',
    href: '/lab/branding/#industrial-pilot',
  },
];

const TOKEN_SPECS: Array<[string, string, boolean]> = [
  ['--cd-color-brand-energy', 'Amarelo Energia · destaque e foco', true],
  ['--cd-color-brand-graphite', 'Grafite da identidade visual', true],
  ['--cd-color-background-page', 'Fundo principal escuro', true],
  ['--cd-color-background-deep', 'Superfície profunda de cards', true],
  ['--cd-color-surface-elevated-dark', 'Superfície elevada', true],
  ['--cd-color-text-primary', 'Texto primário branco AAA', true],
  ['--cd-font-family-brand', 'Família principal Friends', false],
  ['--cd-font-family-condensed', 'Barlow Condensed para impacto editorial', false],
  ['--cd-motion-duration-feedback', 'Duração de micro-feedback (160ms)', false],
  ['--cd-motion-duration-entrance', 'Duração de revelação/entrada (450ms)', false],
  ['--cd-motion-easing-spring', 'Curva de mola amortecida em linear()', false],
  ['--cd-space-24', 'Espaçamento modular padrão (1.5rem)', false],
  ['--cd-radius-pill', 'Raio em pílula para botões e chips', false],
];

const SNIPPETS: CmdItem[] = [
  {
    id: 's-vt',
    category: 'snippet',
    title: 'Cross-Document View Transitions',
    meta: 'CSS opt-in respeitando prefers-reduced-motion',
    keywords: 'view transition cross document css',
    payload: `@media (prefers-reduced-motion: no-preference) {\n  @view-transition { navigation: auto; }\n}`,
  },
  {
    id: 's-dialog',
    category: 'snippet',
    title: 'Dialog Modal Nativo (<dialog>)',
    meta: 'Abertura acessível e restauração automática de foco',
    keywords: 'dialog showmodal escape acessibilidade',
    payload: `const dlg = document.querySelector<HTMLDialogElement>('#meu-dialog');\ndlg?.showModal();`,
  },
  {
    id: 's-anchor',
    category: 'snippet',
    title: 'CSS Anchor Positioning Pill',
    meta: 'Indicador deslizante ancorado ao botão ativo',
    keywords: 'anchor-name position-anchor css',
    payload: `[data-active="true"] { anchor-name: --dock; }\n.pill { position-anchor: --dock; left: anchor(left); width: anchor-size(width); }`,
  },
  {
    id: 's-detent',
    category: 'snippet',
    title: 'Web Audio Mechanical Detent (18 ms)',
    meta: 'Clique tátil procedural em Web Audio API (0 KB)',
    keywords: 'web audio synth clique 18ms',
    payload: `const ctx = new AudioContext();\nconst osc = ctx.createOscillator(), g = ctx.createGain();\nosc.type = 'triangle';\nosc.frequency.setValueAtTime(1450, ctx.currentTime);\nosc.frequency.exponentialRampToValueAtTime(420, ctx.currentTime + 0.018);\ng.gain.setValueAtTime(0.08, ctx.currentTime);\ng.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.018);\nosc.connect(g).connect(ctx.destination);\nosc.start(); osc.stop(ctx.currentTime + 0.02);`,
  },
  {
    id: 's-rm',
    category: 'snippet',
    title: 'Reduced Motion Guard',
    meta: 'Padrão obrigatório para animações e Canvas',
    keywords: 'prefers-reduced-motion matchmedia',
    payload: `const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');\nif (reducedMotion.matches) showFinalStaticFrame();`,
  },
];

function buildCatalog(): CmdItem[] {
  const tokens: CmdItem[] = TOKEN_SPECS.map(([name, desc, isColor]) => {
    const val = readToken(name) || name;
    return {
      id: `t-${name}`,
      category: 'token',
      title: name,
      meta: `${desc} · ${val.slice(0, 38)}`,
      keywords: `token css ${name} ${desc}`,
      payload: `var(${name})`,
      swatch: isColor ? val : undefined,
    };
  });
  return [...ROUTES, ...EXPERIMENTS, ...tokens, ...SNIPPETS];
}

const BADGE_LABEL: Record<Exclude<CmdCategory, 'all'>, string> = {
  route: 'Rota',
  experiment: 'Estúdio',
  token: 'Token',
  snippet: 'Snippet',
};

let dialogEl: HTMLDialogElement | null = null;
let originFocus: HTMLElement | null = null;
let itemsCache: CmdItem[] | null = null;
let onExecuteObserver: ((msg: string) => void) | null = null;
let currentCategory: CmdCategory = 'all';
let activeIndex = 0;
let currentFiltered: CmdItem[] = [];

function injectStyleOnce() {
  if (document.getElementById('cd-cmd-styles')) return;
  const style = document.createElement('style');
  style.id = 'cd-cmd-styles';
  style.textContent = paletteCss;
  document.head.appendChild(style);
}

async function copyPayload(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback abaixo para contextos sem permissão de clipboard.
  }
  return false;
}

function ensureDialog(): HTMLDialogElement {
  if (dialogEl) return dialogEl;
  injectStyleOnce();
  itemsCache = buildCatalog();

  const dlg = document.createElement('dialog');
  dlg.id = 'cd-cmd-dialog';
  dlg.className = 'cmd-dialog';
  dlg.setAttribute('aria-label', 'Command Palette universal do Design System');
  dlg.innerHTML = `
    <div class="cmd-head">
      <label class="cmd-sr-only" for="cd-cmd-input">Buscar rotas, experimentos, tokens ou snippets</label>
      <input id="cd-cmd-input" class="cmd-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="cd-cmd-list" placeholder="Buscar rota, experimento, token --cd-* ou snippet…" />
      <button type="button" class="cmd-close" id="cd-cmd-close">Fechar</button>
    </div>
    <div class="cmd-filters" role="group" aria-label="Filtrar por categoria">
      <button type="button" class="cmd-filter" data-cmd-cat="all" aria-pressed="true">Todos</button>
      <button type="button" class="cmd-filter" data-cmd-cat="route" aria-pressed="false">Rotas</button>
      <button type="button" class="cmd-filter" data-cmd-cat="experiment" aria-pressed="false">Experimentos</button>
      <button type="button" class="cmd-filter" data-cmd-cat="token" aria-pressed="false">Tokens</button>
      <button type="button" class="cmd-filter" data-cmd-cat="snippet" aria-pressed="false">Snippets</button>
    </div>
    <div class="cmd-body">
      <div id="cd-cmd-list" class="cmd-list" role="listbox" aria-label="Comandos disponíveis"></div>
      <p id="cd-cmd-empty" class="cmd-empty" hidden>Nenhum comando encontrado para esta busca.</p>
    </div>
    <div class="cmd-foot">
      <p id="cd-cmd-live" role="status" aria-live="polite">Use ↑/↓ para navegar e Enter para abrir ou copiar.</p>
      <p aria-hidden="true">↑↓ Navegar · Enter Executar · Esc Fechar</p>
    </div>`;

  document.body.appendChild(dlg);
  dialogEl = dlg;

  const input = dlg.querySelector<HTMLInputElement>('#cd-cmd-input')!;
  const list = dlg.querySelector<HTMLDivElement>('#cd-cmd-list')!;
  const empty = dlg.querySelector<HTMLParagraphElement>('#cd-cmd-empty')!;
  const live = dlg.querySelector<HTMLParagraphElement>('#cd-cmd-live')!;
  const filters = Array.from(dlg.querySelectorAll<HTMLButtonElement>('[data-cmd-cat]'));

  const syncSelectionDom = () => {
    const options = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'));
    options.forEach((opt, i) => {
      const selected = i === activeIndex;
      opt.setAttribute('aria-selected', String(selected));
      if (selected) opt.scrollIntoView({ block: 'nearest' });
    });
    if (options.length > 0 && options[activeIndex]) {
      input.setAttribute('aria-activedescendant', options[activeIndex].id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const render = () => {
    const query = input.value.trim().toLowerCase();
    const source = itemsCache ?? [];
    currentFiltered = source.filter((item) => {
      if (currentCategory !== 'all' && item.category !== currentCategory) return false;
      if (!query) return true;
      return `${item.title} ${item.meta} ${item.keywords}`.toLowerCase().includes(query);
    });

    if (currentFiltered.length === 0) {
      list.innerHTML = '';
      list.hidden = true;
      empty.hidden = false;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      live.textContent = '0 resultados encontrados.';
      activeIndex = 0;
      return;
    }

    if (activeIndex >= currentFiltered.length) activeIndex = 0;
    list.hidden = false;
    empty.hidden = true;
    input.setAttribute('aria-expanded', 'true');
    list.innerHTML = currentFiltered
      .map((item, idx) => {
        const dot = item.swatch
          ? `<span class="cmd-swatch" style="background:${item.swatch}" aria-hidden="true"></span>`
          : '';
        // Links nativos entram nas regras de prefetch. O foco permanece no combobox.
        const tag = item.href ? 'a' : 'div';
        const link = item.href ? ` href="${publicHref(item.href)}" tabindex="-1"` : '';
        return `<${tag}${link} class="cmd-option" role="option" id="cd-cmd-opt-${idx}" aria-selected="${idx === activeIndex}" data-cmd-idx="${idx}"><div class="cmd-option__main"><span class="cmd-option__title">${dot}${item.title}</span><span class="cmd-option__meta">${item.meta}</span></div><span class="cmd-option__badge">${BADGE_LABEL[item.category]}</span></${tag}>`;
      })
      .join('');

    live.textContent = `${currentFiltered.length} ${currentFiltered.length === 1 ? 'resultado disponível' : 'resultados disponíveis'}.`;
    syncSelectionDom();
  };

  const executeItem = async (item: CmdItem | undefined) => {
    if (!item) return;
    if (item.href) {
      const msg = `Navegando para ${item.title} (${item.href}).`;
      live.textContent = msg;
      onExecuteObserver?.(msg);
      // Em outra página, a paleta fecha só na troca (abaixo): um link escondido antes disso faz o
      // navegador descartar o prefetch dele.
      if (new URL(publicHref(item.href), location.href).pathname === location.pathname)
        closeDialog();
      return;
    }
    if (item.payload) {
      const copied = await copyPayload(item.payload);
      const msg = copied
        ? `Copiado para a área de transferência: ${item.title}.`
        : `Selecionado ${item.title}: ${item.payload}`;
      live.textContent = msg;
      onExecuteObserver?.(msg);
    }
  };

  const closeDialog = () => {
    if (dlg.open) dlg.close();
    const target = originFocus;
    originFocus = null;
    if (target && target.isConnected) target.focus({ preventScroll: true });
  };

  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDialog();
  });

  // pageswap vem antes da captura da View Transition; pagehide cobre quem não tem o evento.
  for (const type of ['pageswap', 'pagehide']) addEventListener(type, closeDialog);

  dlg.querySelector('#cd-cmd-close')?.addEventListener('click', closeDialog);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) closeDialog();
    const option = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd-idx]');
    if (option) {
      const idx = Number(option.dataset.cmdIdx);
      activeIndex = idx;
      syncSelectionDom();
      void executeItem(currentFiltered[idx]);
    }
  });

  filters.forEach((btn) => {
    btn.addEventListener('click', () => {
      currentCategory = (btn.dataset.cmdCat as CmdCategory) || 'all';
      filters.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      activeIndex = 0;
      render();
      input.focus();
    });
  });

  input.addEventListener('input', () => {
    activeIndex = 0;
    render();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentFiltered.length > 0) {
        activeIndex = (activeIndex + 1) % currentFiltered.length;
        syncSelectionDom();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentFiltered.length > 0) {
        activeIndex = (activeIndex - 1 + currentFiltered.length) % currentFiltered.length;
        syncSelectionDom();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      activeIndex = 0;
      syncSelectionDom();
    } else if (e.key === 'End') {
      e.preventDefault();
      activeIndex = Math.max(0, currentFiltered.length - 1);
      syncSelectionDom();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      list.querySelector<HTMLElement>('[aria-selected="true"]')?.click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeDialog();
    }
  });

  render();
  (dlg as HTMLDialogElement & { __renderCmd?: () => void }).__renderCmd = render;
  return dlg;
}

export function openCommandPalette(options?: {
  query?: string;
  category?: CmdCategory;
  trigger?: HTMLElement | null;
}): void {
  const dlg = ensureDialog() as HTMLDialogElement & { __renderCmd?: () => void };
  originFocus =
    options?.trigger ??
    (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  if (options?.category) {
    currentCategory = options.category;
    dlg.querySelectorAll<HTMLButtonElement>('[data-cmd-cat]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.cmdCat === currentCategory));
    });
  }

  const input = dlg.querySelector<HTMLInputElement>('#cd-cmd-input');
  if (input && options?.query !== undefined) {
    input.value = options.query;
  }

  activeIndex = 0;
  dlg.__renderCmd?.();
  if (!dlg.open) dlg.showModal();
  input?.focus();
  input?.select();
}

export function mountCommandPaletteSection(section: HTMLElement): void {
  const status = section.querySelector<HTMLElement>('#cmd-section-status');
  onExecuteObserver = (msg) => {
    if (status) status.textContent = msg;
  };

  section.querySelectorAll<HTMLButtonElement>('[data-cmd-launch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = (btn.dataset.cmdCategory as CmdCategory) || 'all';
      const query = btn.dataset.cmdQuery ?? '';
      openCommandPalette({ category: cat, query, trigger: btn });
    });
  });
}
