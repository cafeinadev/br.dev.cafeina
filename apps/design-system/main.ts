import { readToken } from '../../src/shared/token-values';

/* ============ Dados ============ */
const brandColors = [
  { name: 'Amarelo Energia', token: '--cd-color-brand-energy', darkText: true },
  { name: 'Grafite', token: '--cd-color-brand-graphite', darkText: false },
  { name: 'Branco', token: '--cd-color-neutral-white', darkText: true },
  { name: 'Preto', token: '--cd-color-neutral-black', darkText: false },
];

const surfaceColors = [
  { name: 'Superfície suave', token: '--cd-color-surface-muted' },
  { name: 'Superfície elevada', token: '--cd-color-surface-elevated-dark' },
  { name: 'Superfície elevada · hover', token: '--cd-color-surface-elevated-dark-hover' },
  { name: 'Borda padrão', token: '--cd-color-border-default' },
  { name: 'Primário · hover', token: '--cd-color-button-primary-hover' },
];

const typeScale = [
  {
    role: 'Display',
    usage: 'Aberturas de hero e títulos de impacto.',
    cls: 'sample sample--display',
  },
  { role: 'Título 1', usage: 'Título principal de página.', cls: 'sample sample--h1' },
  { role: 'Título 2', usage: 'Cabeçalho de seção.', cls: 'sample sample--h2' },
  { role: 'Título 3', usage: 'Subtítulos e títulos de card.', cls: 'sample sample--h3' },
  {
    role: 'Corpo grande',
    usage: 'Introduções e parágrafos de destaque.',
    cls: 'sample sample--lead',
  },
  { role: 'Corpo', usage: 'Texto corrido padrão.', cls: 'sample sample--body' },
  { role: 'Legenda', usage: 'Eyebrows e metadados, em caixa alta.', cls: 'sample sample--caption' },
];

const horizontalLogos = [
  {
    name: 'Principal',
    note: 'Aplicação preferencial, sobre fundos claros.',
    file: 'horizontal-principal',
    background: 'light',
  },
  {
    name: 'Branco',
    note: 'Fundos escuros, grafite ou preto.',
    file: 'horizontal-branco',
    background: 'dark',
  },
  {
    name: 'Amarelo',
    note: 'Monocromática de destaque sobre fundo escuro.',
    file: 'horizontal-amarelo',
    background: 'dark',
  },
  {
    name: 'Preto',
    note: 'Monocromática para fundos claros e impressão P&B.',
    file: 'horizontal-preto',
    background: 'light',
  },
];

const verticalLogos = [
  {
    name: 'Principal',
    note: 'Formatos quadrados e composições centralizadas.',
    file: 'vertical-principal',
    background: 'light',
  },
  {
    name: 'Branco',
    note: 'Fundos escuros, grafite ou preto.',
    file: 'vertical-branco',
    background: 'dark',
  },
  {
    name: 'Amarelo',
    note: 'Monocromática de destaque sobre fundo escuro.',
    file: 'vertical-amarelo',
    background: 'dark',
  },
  {
    name: 'Preto',
    note: 'Monocromática para fundos claros.',
    file: 'vertical-preto',
    background: 'light',
  },
];

const symbolLogos = [
  {
    name: 'Símbolo amarelo',
    note: 'Favicon, avatares e selos sobre fundo escuro.',
    file: 'simbolo-amarelo',
    background: 'dark',
  },
  {
    name: 'Símbolo branco',
    note: 'Fundos escuros de alto contraste.',
    file: 'simbolo-branco',
    background: 'dark',
  },
  {
    name: 'Símbolo preto',
    note: 'Fundos claros e impressão P&B.',
    file: 'simbolo-preto',
    background: 'light',
  },
  {
    name: 'Raio — elemento de apoio',
    note: 'Faísca do símbolo, usada como recurso gráfico e na animação de marca.',
    file: 'raio',
    background: 'dark',
  },
];

const logoDonts = [
  {
    title: 'Não aplique sobre fundos coloridos',
    copy: 'Fundos saturados reduzem o contraste. Use a versão negativa.',
  },
  {
    title: 'Não recomponha os elementos',
    copy: 'Símbolo e logotipo não devem ser redimensionados ou reposicionados isoladamente.',
  },
  {
    title: 'Não reduza abaixo do mínimo',
    copy: 'A marca não deve ter menos de 20 mm de altura em materiais gráficos.',
  },
  {
    title: 'Respeite a área de proteção',
    copy: 'Nenhum elemento deve invadir a margem de 2x ao redor da marca.',
  },
];

const spacingScale = [
  '--cd-space-4',
  '--cd-space-8',
  '--cd-space-12',
  '--cd-space-16',
  '--cd-space-24',
  '--cd-space-32',
  '--cd-space-48',
  '--cd-space-64',
  '--cd-space-96',
];

const radiusScale = ['--cd-radius-sm', '--cd-radius-md', '--cd-radius-pill'];

const mockups = [
  {
    name: 'Web',
    note: 'A landing rodando em desktop.',
    src: '/brand/mockups/macbook-site-1600.webp',
  },
  {
    name: 'Mobile',
    note: 'Layout responsivo na palma da mão.',
    src: '/brand/mockups/iphone-showcase-1600.webp',
  },
  {
    name: 'App',
    note: 'O símbolo como ícone de aplicativo iOS.',
    src: '/brand/mockups/ios-app-1600.webp',
  },
  {
    name: 'Grande formato',
    note: 'A marca em painel LED de ambiente urbano.',
    src: '/brand/mockups/subway-led-1600.webp',
  },
  {
    name: 'Cartão',
    note: 'Papelaria — cartão de visita.',
    src: '/brand/mockups/paper-card-1600.webp',
  },
  {
    name: 'Caderno',
    note: 'Capa de caderno institucional.',
    src: '/brand/mockups/notebooks-1600.webp',
  },
  { name: 'Caneca', note: 'Brinde — caneca da marca.', src: '/brand/mockups/caneca-1600.webp' },
  {
    name: 'Vestuário',
    note: 'Camiseta com a marca aplicada.',
    src: '/brand/mockups/camisa-1600.webp',
  },
];

const pecas = [
  {
    name: 'Banner — Facebook',
    note: 'Capa para a página no Facebook.',
    src: '/brand/pecas/banner-facebook.jpg',
  },
  {
    name: 'Banner — YouTube',
    note: 'Arte de canal do YouTube.',
    src: '/brand/pecas/banner-youtube.jpg',
  },
];

/* ============ Render ============ */
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);

function setHtml(sel: string, html: string) {
  const el = $(sel);
  if (el) el.innerHTML = html;
}

setHtml(
  '[data-brand-colors]',
  brandColors
    .map((c) => {
      const hex = readToken(c.token).replace(/^#([\da-f])([\da-f])([\da-f])$/i, '#$1$1$2$2$3$3');
      const number = Number.parseInt(hex.slice(1), 16);
      const rgb = `rgb(${number >> 16}, ${(number >> 8) & 255}, ${number & 255})`;
      const ink = c.darkText ? '--cd-color-neutral-black' : '--cd-color-neutral-white';
      return `
      <article class="ds__swatch">
        <div class="ds__swatch-chip" style="background:var(${c.token});color:var(${ink})">
          <span>Aa</span>
        </div>
        <div class="ds__swatch-body">
          <h4>${c.name}</h4>
          <button type="button" class="ds__token" data-copy="${c.token}"><code>${c.token}</code></button>
          <dl class="ds__swatch-values">
            <div><dt>HEX</dt><dd><button type="button" data-copy="${hex}">${hex}</button></dd></div>
            <div><dt>RGB</dt><dd><button type="button" data-copy="${rgb}">${rgb}</button></dd></div>
          </dl>
        </div>
      </article>`;
    })
    .join(''),
);

setHtml(
  '[data-surface-colors]',
  surfaceColors
    .map(
      (c) => `
      <li>
        <span class="ds__token-dot" style="background:var(${c.token})" aria-hidden="true"></span>
        <span class="ds__token-name">${c.name}</span>
        <button type="button" class="ds__token" data-copy="${c.token}"><code>${c.token}</code></button>
        <button type="button" class="ds__token-value" data-copy="${readToken(c.token)}">${readToken(c.token)}</button>
      </li>`,
    )
    .join(''),
);

setHtml(
  '[data-type-scale]',
  typeScale
    .map(
      (t) => `
      <article class="ds__type-row">
        <p class="${t.cls}">${t.role}</p>
        <dl class="ds__type-meta">
          <div><dt>Peso</dt><dd data-type-weight></dd></div>
          <div><dt>Tamanho</dt><dd data-type-size></dd></div>
          <div><dt>Entrelinha</dt><dd data-type-leading></dd></div>
          <div><dt>Uso</dt><dd>${t.usage}</dd></div>
        </dl>
      </article>`,
    )
    .join(''),
);

for (const row of document.querySelectorAll('.ds__type-row')) {
  const sample = row.querySelector('.sample');
  if (!sample) continue;
  const style = getComputedStyle(sample);
  for (const [selector, value] of [
    ['[data-type-weight]', style.fontWeight],
    ['[data-type-size]', style.getPropertyValue('--sample-size').trim()],
    ['[data-type-leading]', style.getPropertyValue('--sample-leading').trim()],
  ]) {
    const field = row.querySelector(selector);
    if (field) field.textContent = value;
  }
}

function logoCard(
  logo: (typeof horizontalLogos)[number],
  kind: 'horizontal' | 'vertical' | 'symbol',
) {
  const preview =
    kind === 'vertical'
      ? 'ds__logo-preview ds__logo-preview--tall'
      : kind === 'symbol'
        ? 'ds__logo-preview ds__logo-preview--square'
        : 'ds__logo-preview';
  const label =
    logo.file === 'raio'
      ? 'Elemento gráfico raio Cafeína Dev'
      : kind === 'symbol'
        ? `Símbolo Cafeína Dev — ${logo.name}`
        : `Logo ${kind} Cafeína Dev — ${logo.name}`;
  // Símbolos e raio têm viewBox justo; as proporções evitam salto de layout.
  const [width, height] =
    logo.file === 'raio' ? [37, 51] : kind === 'symbol' ? [78, 69] : [500, 500];
  return `
    <article class="ds__logo-card">
      <div class="${preview}" data-bg="${logo.background}">
        <img src="/brand/logos/${logo.file}.svg" alt="${label}" width="${width}" height="${height}" loading="lazy" />
      </div>
      <div class="ds__logo-info">
        <h4>${logo.name}</h4>
        <p>${logo.note}</p>
        <div class="ds__logo-actions">
          <a href="/brand/logos/${logo.file}.svg" download="${logo.file}.svg">SVG</a>
          <a href="/brand/logos/${logo.file}.png" download="${logo.file}.png">PNG</a>
        </div>
      </div>
    </article>`;
}

setHtml(
  '[data-logos="horizontal"]',
  horizontalLogos.map((l) => logoCard(l, 'horizontal')).join(''),
);
setHtml('[data-logos="vertical"]', verticalLogos.map((l) => logoCard(l, 'vertical')).join(''));
setHtml('[data-logos="symbol"]', symbolLogos.map((l) => logoCard(l, 'symbol')).join(''));

setHtml(
  '[data-donts]',
  logoDonts
    .map(
      (d) => `
      <li class="ds__dont">
        <span class="ds__dont-mark" aria-hidden="true">✕</span>
        <div><h4>${d.title}</h4><p>${d.copy}</p></div>
      </li>`,
    )
    .join(''),
);

setHtml(
  '[data-spacing]',
  spacingScale
    .map(
      (token) => `
      <li>
        <span class="ds__scale-bar" style="width:var(${token})" aria-hidden="true"></span>
        <button type="button" class="ds__token" data-copy="${token}"><code>${token}</code></button>
        <span class="ds__scale-value">${readToken(token)}</span>
      </li>`,
    )
    .join(''),
);

setHtml(
  '[data-radius]',
  radiusScale
    .map(
      (token) => `
      <li>
        <span class="ds__radius-demo" style="border-radius:var(${token})" aria-hidden="true"></span>
        <button type="button" class="ds__token" data-copy="${token}"><code>${token}</code></button>
        <span class="ds__scale-value">${readToken(token)}</span>
      </li>`,
    )
    .join(''),
);

function shotCard(shot: (typeof mockups)[number]) {
  return `
    <li class="ds__shot">
      <img src="${shot.src}" alt="${shot.name}" loading="lazy" />
      <div class="ds__shot-info"><h4>${shot.name}</h4><p>${shot.note}</p></div>
    </li>`;
}

setHtml('[data-mockups]', mockups.map(shotCard).join(''));
setHtml('[data-pecas]', pecas.map(shotCard).join(''));

/* ============ Copiar para a área de transferência ============ */
const toast = $('[data-toast]');
let toastTimer: number | undefined;

document.addEventListener('click', async (event) => {
  if (!(event.target instanceof Element)) return;
  const value = event.target.closest<HTMLElement>('[data-copy]')?.dataset.copy;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    if (!toast) return;
    toast.textContent = `Copiado: ${value}`;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 1600);
  } catch {
    /* clipboard indisponível — ignora */
  }
});

/* ============ Scrollspy da navegação lateral ============ */
const navLinks = new Map<string, HTMLAnchorElement>();
document.querySelectorAll<HTMLAnchorElement>('.ds__nav a[href^="#"]').forEach((link) => {
  navLinks.set(link.hash.slice(1), link);
});

const sections = document.querySelectorAll('section[id]');
if (sections.length && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        navLinks.forEach((link, id) => {
          if (id === entry.target.id) {
            link.setAttribute('aria-current', 'true');
          } else {
            link.removeAttribute('aria-current');
          }
        });
      }
    },
    { rootMargin: '-45% 0px -50% 0px', threshold: 0 },
  );
  sections.forEach((section) => observer.observe(section));
}

/* ============ Navegação ============ */
const sidebar = $('[data-sidebar]');
const drawerToggle = $<HTMLButtonElement>('[data-drawer-toggle]');
const narrowQuery = matchMedia('(max-width: 960px)');
const drawerKey = 'cd-ds-drawer';

if (sidebar && drawerToggle) {
  let desktopExpanded = true;
  let mobileExpanded = false;

  try {
    desktopExpanded = localStorage.getItem(drawerKey) !== 'close';
  } catch {
    // O menu continua funcionando com armazenamento bloqueado.
  }

  const renderMenu = () => {
    const mobile = narrowQuery.matches;
    const expanded = mobile ? mobileExpanded : desktopExpanded;
    sidebar.classList.toggle('is-drawer-open', expanded);
    sidebar.classList.toggle('is-drawer-close', !mobile && !expanded);
    drawerToggle.setAttribute('aria-expanded', String(expanded));
    drawerToggle.setAttribute('aria-label', expanded ? 'Recolher menu' : 'Expandir menu');
  };

  const closeMobileMenu = () => {
    if (!narrowQuery.matches || !mobileExpanded) return;
    mobileExpanded = false;
    renderMenu();
  };

  renderMenu();
  sidebar.classList.add('has-drawer');
  drawerToggle.hidden = false;

  drawerToggle.addEventListener('click', () => {
    if (narrowQuery.matches) {
      mobileExpanded = !mobileExpanded;
    } else {
      desktopExpanded = !desktopExpanded;
      try {
        localStorage.setItem(drawerKey, desktopExpanded ? 'open' : 'close');
      } catch {
        // O estado atual continua disponível nesta página.
      }
    }
    renderMenu();
  });

  for (const [id, link] of navLinks) {
    link.addEventListener('click', () => {
      if (!narrowQuery.matches) return;
      closeMobileMenu();
      document.getElementById(id)?.focus({ preventScroll: true });
    });
  }

  sidebar.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node) || !sidebar.contains(event.relatedTarget)) {
      closeMobileMenu();
    }
  });

  sidebar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && narrowQuery.matches && mobileExpanded) {
      drawerToggle.focus();
      closeMobileMenu();
    }
  });

  narrowQuery.addEventListener('change', () => {
    if (narrowQuery.matches && sidebar.contains(document.activeElement)) drawerToggle.focus();
    mobileExpanded = false;
    renderMenu();
  });
}

/* ============ Componentes comerciais (#21) ============ */
document.querySelectorAll<HTMLButtonElement>('[data-dialog-open]').forEach((trigger) => {
  const dialogId = trigger.dataset.dialogOpen;
  const dialog = dialogId ? document.getElementById(dialogId) : null;
  if (!(dialog instanceof HTMLDialogElement)) return;

  trigger.addEventListener('click', () => {
    if (!dialog.open) dialog.showModal();
  });

  dialog.querySelectorAll<HTMLButtonElement>('[data-dialog-close]').forEach((closeBtn) => {
    closeBtn.addEventListener('click', () => dialog.close());
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
});

const scopeChips = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-scope-chip]'));
for (const chip of scopeChips) {
  chip.addEventListener('click', () => {
    const next = chip.getAttribute('aria-pressed') !== 'true';
    chip.setAttribute('aria-pressed', String(next));
  });
}

const briefingForm = $<HTMLFormElement>('#ds-briefing-form');
const briefingStatus = $<HTMLElement>('#ds-form-status');
if (briefingForm && briefingStatus) {
  briefingForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!briefingForm.checkValidity()) {
      briefingForm.reportValidity();
      briefingStatus.textContent =
        'Revise os campos destacados para validar o briefing antes do envio.';
      return;
    }

    const name = ($<HTMLInputElement>('#ds-field-name')?.value ?? '').trim();
    const timeline =
      $<HTMLSelectElement>('#ds-field-timeline')?.selectedOptions[0]?.textContent ?? '';
    const activeScopes = scopeChips
      .filter((chip) => chip.getAttribute('aria-pressed') === 'true')
      .map((chip) => chip.textContent?.trim())
      .filter(Boolean);

    const scopesLabel = activeScopes.length ? activeScopes.join(', ') : 'Escopo geral';
    briefingStatus.textContent = `Briefing validado para ${name} · Frentes: ${scopesLabel} · Janela: ${timeline}.`;
  });

  briefingForm.addEventListener('reset', () => {
    scopeChips.forEach((chip, index) => {
      chip.setAttribute('aria-pressed', index === 0 ? 'true' : 'false');
    });
    briefingStatus.textContent = 'Campos obrigatórios usam validação HTML nativa e :user-invalid.';
  });
}
