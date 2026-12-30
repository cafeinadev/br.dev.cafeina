const WHATSAPP = '5581997070825';
const EMAIL = 'contato@cafeina.dev.br';
const SVG_NS = 'http://www.w3.org/2000/svg';

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});
const num = (value: number, digits = 0) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function readNumber(input: HTMLInputElement | null, fallback: number): number {
  if (!input) return fallback;
  const value = input.valueAsNumber;
  if (!Number.isFinite(value)) return fallback;
  return clamp(value, Number(input.min || -Infinity), Number(input.max || Infinity));
}

const whatsappUrl = (text: string) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`;
const mailUrl = (subject: string, body: string) =>
  `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/* ------------------------------------------------------------------ */
/* Configurador B2B de Escopo & Cotação                                */
/* ------------------------------------------------------------------ */

type Preset = 'software' | 'industrial';

interface QuoteLine {
  id: string;
  label: string;
  qty: number;
  unitPrice: number;
  unit: 'once' | 'month';
  subtotal: number;
  days: number;
}

const PRESET_LABEL: Record<Preset, string> = {
  software: 'Engenharia de Software · Cafeína Dev',
  industrial: 'Locação Industrial · Bravo/Mega',
};

export function mountScopeConfigurator(section: HTMLElement): void {
  const form = section.querySelector<HTMLFormElement>('#cm-quote-form');
  if (!form) return;
  const groups = Array.from(form.querySelectorAll<HTMLFieldSetElement>('[data-cm-preset]'));
  const total = form.querySelector<HTMLOutputElement>('#cm-total');
  const breakdown = form.querySelector<HTMLElement>('#cm-breakdown');
  const status = form.querySelector<HTMLElement>('#cm-status');
  const months = form.querySelector<HTMLInputElement>('#cm-months');
  const urgency = form.querySelector<HTMLSelectElement>('#cm-urgency');
  const payloadWrap = form.querySelector<HTMLElement>('#cm-payload');
  const payloadText = form.querySelector<HTMLTextAreaElement>('#cm-payload-text');
  const send = form.querySelector<HTMLAnchorElement>('#cm-send');
  const copy = form.querySelector<HTMLButtonElement>('#cm-copy');
  const pdfBtn = form.querySelector<HTMLButtonElement>('#cm-pdf-btn');
  let blobUrl = '';

  const preset = (): Preset =>
    (form.querySelector<HTMLInputElement>('input[name="preset"]:checked')?.value as Preset) ??
    'software';

  const syncRows = () => {
    for (const row of form.querySelectorAll<HTMLTableRowElement>('[data-cm-item]')) {
      const check = row.querySelector<HTMLInputElement>('input[type="checkbox"]');
      const qty = row.querySelector<HTMLInputElement>('input[type="number"]');
      if (check && qty) qty.disabled = !check.checked;
    }
  };

  const syncPreset = () => {
    const active = preset();
    for (const group of groups) {
      const off = group.dataset.cmPreset !== active;
      group.hidden = off;
      group.disabled = off;
    }
  };

  const lines = (): QuoteLine[] => {
    const group = groups.find((g) => g.dataset.cmPreset === preset());
    if (!group) return [];
    const duration = readNumber(months, 1);
    return Array.from(group.querySelectorAll<HTMLTableRowElement>('[data-cm-item]')).flatMap(
      (row) => {
        const check = row.querySelector<HTMLInputElement>('input[type="checkbox"]');
        if (!check?.checked) return [];
        const qty = Math.round(readNumber(row.querySelector('input[type="number"]'), 1));
        const unitPrice = Number(row.dataset.price);
        const unit = row.dataset.unit === 'month' ? 'month' : 'once';
        const label = check.parentElement?.textContent?.trim() ?? check.value;
        return [
          {
            id: check.value,
            label,
            qty,
            unitPrice,
            unit,
            subtotal: unitPrice * qty * (unit === 'month' ? duration : 1),
            days: Number(row.dataset.days) * qty,
          },
        ];
      },
    );
  };

  const quote = () => {
    const items = lines();
    const priority = urgency?.value === 'priority';
    const factor = priority ? 1.2 : 1;
    const base = items.reduce((sum, item) => sum + item.subtotal, 0);
    const rawDays =
      preset() === 'software'
        ? items.reduce((sum, item) => sum + item.days, 0)
        : Math.max(0, ...items.map((item) => item.days / item.qty));
    const leadTimeDays = Math.max(items.length ? 1 : 0, Math.ceil(rawDays * (priority ? 0.7 : 1)));
    return {
      preset: preset(),
      items,
      months: readNumber(months, 1),
      urgency: priority ? 'priority' : 'standard',
      total: Math.round(base * factor),
      leadTimeDays,
    };
  };

  // Compartilha só os itens e as condições comerciais. O contato fica fora do endereço.
  const shareUrl = (q: ReturnType<typeof quote>) => {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('preset', q.preset);
    url.searchParams.set('months', String(q.months));
    url.searchParams.set('urgency', q.urgency);
    for (const item of q.items) url.searchParams.set(item.id, String(item.qty));
    url.hash = section.id;
    return url.href;
  };

  const restore = () => {
    const params = new URLSearchParams(location.search);
    const group = groups.find((g) => g.dataset.cmPreset === params.get('preset'));
    if (!group) return;
    const validQty = (input: HTMLInputElement, name: string) => {
      const n = Number(params.get(name));
      return Number.isInteger(n) && n >= Number(input.min) && n <= Number(input.max) ? n : null;
    };
    const items = [...group.querySelectorAll('[data-cm-item]')].map((row) => {
      const check = row.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      const qty = row.querySelector<HTMLInputElement>('input[type="number"]')!;
      return { check, qty, value: validQty(qty, check.value) };
    });
    if (!items.some(({ value }) => value !== null)) return;
    for (const radio of form.querySelectorAll<HTMLInputElement>('input[name="preset"]'))
      radio.checked = radio.value === group.dataset.cmPreset;
    if (months) months.value = String(validQty(months, 'months') ?? months.defaultValue);
    if (urgency) urgency.value = params.get('urgency') === 'priority' ? 'priority' : 'standard';
    for (const { check, qty, value } of items) {
      check.checked = value !== null;
      if (value !== null) qty.value = String(value);
    }
  };

  const render = () => {
    const q = quote();
    if (total) total.value = q.items.length ? brl.format(q.total) : 'R$ 0';
    if (breakdown) {
      breakdown.textContent = q.items.length
        ? `${q.items.length} ${q.items.length === 1 ? 'item' : 'itens'} · ${
            q.preset === 'software' ? 'entrega' : 'mobilização'
          } em ${q.leadTimeDays} dias úteis · ${q.months} ${q.months === 1 ? 'mês' : 'meses'}${
            q.urgency === 'priority' ? ' · prioritário' : ''
          }`
        : 'Selecione ao menos um item.';
    }
    if (payloadWrap) payloadWrap.hidden = true;
  };

  form.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.name === 'preset') syncPreset();
    syncRows();
    render();
  });
  form.addEventListener('input', render);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = quote();
    if (!q.items.length) {
      if (status) status.textContent = 'Selecione ao menos um item antes de gerar a cotação.';
      return;
    }
    if (!form.checkValidity()) {
      form.reportValidity();
      if (status)
        status.textContent = 'Revise os campos destacados: nome e e-mail são obrigatórios.';
      return;
    }
    const data = new FormData(form);
    const contact = {
      name: String(data.get('name') ?? '').trim(),
      company: String(data.get('company') ?? '').trim(),
      email: String(data.get('email') ?? '').trim(),
    };
    const channel = String(data.get('channel') ?? 'whatsapp');
    const summary = [
      `Cotação de referência — ${PRESET_LABEL[q.preset]}`,
      `Contato: ${contact.name}${contact.company ? ` (${contact.company})` : ''} · ${contact.email}`,
      ...q.items.map(
        (item) =>
          `• ${item.qty}× ${item.label}: ${brl.format(item.subtotal)}${
            item.unit === 'month' ? ` (${q.months} meses)` : ''
          }`,
      ),
      `Prazo: ${q.urgency === 'priority' ? 'prioritário' : 'padrão'} · ${q.leadTimeDays} dias úteis`,
      `Total estimado: ${brl.format(q.total)}`,
      'Gerado no Commerce Studio do Design System Cafeína Dev (valores de demonstração).',
    ].join('\n');

    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = '';
    let text = summary;
    if (!send) return;
    send.removeAttribute('download');
    if (channel === 'crm') {
      const payload = {
        schema: 'cafeina.quote/v1',
        source: 'design-system/lab/commerce',
        createdAt: new Date().toISOString(),
        currency: 'BRL',
        contact,
        ...q,
      };
      text = JSON.stringify(payload, null, 2);
      blobUrl = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      send.href = blobUrl;
      send.download = `cotacao-${q.preset}-${Date.now()}.json`;
      send.textContent = 'Baixar JSON para CRM';
    } else if (channel === 'email') {
      send.href = mailUrl(`Cotação — ${PRESET_LABEL[q.preset]}`, summary);
      send.textContent = 'Abrir e-mail';
    } else {
      send.href = whatsappUrl(summary);
      send.textContent = 'Abrir no WhatsApp ↗';
    }
    if (payloadText) payloadText.value = text;
    if (payloadWrap) payloadWrap.hidden = false;
    if (status) {
      status.textContent = `Payload ${
        channel === 'crm' ? 'JSON' : channel === 'email' ? 'de e-mail' : 'de WhatsApp'
      } gerado para ${contact.name}: ${brl.format(q.total)}.`;
    }
  });

  copy?.addEventListener('click', async () => {
    if (!payloadText) return;
    try {
      await navigator.clipboard.writeText(payloadText.value);
      if (status) status.textContent = 'Payload copiado para a área de transferência.';
    } catch {
      payloadText.select();
      if (status) status.textContent = 'Texto selecionado. Use Ctrl+C ou ⌘C para copiar.';
    }
  });

  pdfBtn?.addEventListener('click', async () => {
    const q = quote();
    if (!q.items.length) {
      if (status) status.textContent = 'Selecione ao menos um item antes de gerar a proposta em PDF.';
      return;
    }
    if (!form.checkValidity()) {
      form.reportValidity();
      if (status)
        status.textContent = 'Revise os campos destacados: nome e e-mail são obrigatórios.';
      return;
    }
    const data = new FormData(form);
    const contact = {
      name: String(data.get('name') ?? '').trim(),
      company: String(data.get('company') ?? '').trim(),
      email: String(data.get('email') ?? '').trim(),
    };
    pdfBtn.disabled = true;
    try {
      const { downloadProposalPdf, createProposalCode } = await import('./proposal-pdf');
      const issuedAt = new Date();
      const seed = [
        q.preset,
        contact.name,
        contact.company,
        q.urgency,
        q.months,
        ...q.items.map((item) => `${item.id}:${item.qty}`),
      ].join('|');
      const code = createProposalCode(seed, issuedAt.toISOString());
      const base = q.items.reduce((sum, item) => sum + item.subtotal, 0);
      const rows = q.items.map((item) => ({
        item: item.label,
        amount: item.unit === 'month' ? `${item.qty}× (${q.months} m)` : `${item.qty} un`,
        detail:
          item.unit === 'month'
            ? `Recorrente mensal · ${item.days > 0 ? `${item.days} d úteis` : 'contínuo'}`
            : `Entrega única · ${item.days > 0 ? `${item.days} d úteis` : 'incluso'}`,
        unit: `${brl.format(item.unitPrice)}${item.unit === 'month' ? '/mês' : '/un'}`,
        subtotal: brl.format(item.subtotal),
      }));
      if (q.urgency === 'priority' && q.total > base) {
        rows.push({
          item: 'Aceleração prioritária (+20%)',
          amount: '1×',
          detail: 'Redução estimada de 30% no prazo',
          unit: '+20%',
          subtotal: brl.format(q.total - base),
        });
      }
      const modeTitle =
        q.preset === 'software' ? 'ENGENHARIA DE SOFTWARE' : 'LOCAÇÃO INDUSTRIAL';
      downloadProposalPdf({
        source: 'commerce',
        filename: `proposta-comercial-${code.toLowerCase()}.pdf`,
        code,
        title: `PROPOSTA COMERCIAL — ${modeTitle}`,
        subtitle: PRESET_LABEL[q.preset],
        issuedAt,
        validDays: 15,
        lead: {
          name: contact.name,
          document: contact.company || undefined,
          contact: contact.email,
        },
        summaryPairs: [
          ['Modalidade', PRESET_LABEL[q.preset]],
          ['Itens selecionados', String(q.items.length)],
          ['Duração de referência', `${q.months} ${q.months === 1 ? 'mês' : 'meses'}`],
          [
            'Prazo estimado',
            `${q.leadTimeDays} dias úteis (${q.urgency === 'priority' ? 'prioritário' : 'padrão'})`,
          ],
        ],
        rows,
        totalLabel: 'TOTAL ESTIMADO',
        totalValue: brl.format(q.total),
        totalSubtext: `${q.items.length} ${q.items.length === 1 ? 'item' : 'itens'} · ${
          q.preset === 'software' ? 'entrega' : 'mobilização'
        } em ${q.leadTimeDays} dias úteis`,
        disclaimer:
          'Proposta comercial demonstrativa gerada no Commerce Studio (Cafeína Dev). Os valores unitários são referências fictícias para simulação de escopo e não constituem oferta vinculante da Cafeína Dev, Bravo Equipamentos ou Mega Equipamentos.',
        shareUrl: shareUrl(q),
      });
      if (status) status.textContent = `Proposta ${code} gerada em PDF.`;
    } finally {
      pdfBtn.disabled = false;
    }
  });

  restore();
  syncPreset();
  syncRows();
  render();
}

/* ------------------------------------------------------------------ */
/* Simulador Executivo de ROI & Performance Web                        */
/* ------------------------------------------------------------------ */

// Google/SOASTA (2017): aumento da probabilidade de rejeição em relação a 1 s.
const BOUNCE_CURVE: Array<[number, number]> = [
  [1, 0],
  [3, 32],
  [5, 90],
  [6, 106],
  [10, 123],
];

export function bounceIncrease(seconds: number): number {
  if (seconds <= BOUNCE_CURVE[0][0]) return 0;
  for (let i = 1; i < BOUNCE_CURVE.length; i += 1) {
    const [x1, y1] = BOUNCE_CURVE[i];
    if (seconds <= x1) {
      const [x0, y0] = BOUNCE_CURVE[i - 1];
      return y0 + ((seconds - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return BOUNCE_CURVE[BOUNCE_CURVE.length - 1][1];
}

// Lighthouse Slow 4G: 1,6 Mbps e RTT de 150 ms (4 RTT para DNS, TCP, TLS e requisição).
export const transferSeconds = (kb: number) => 0.6 + (kb * 8) / 1600;

type MetricId = 'ttfb' | 'lcp' | 'transfer' | 'bounce';

interface Metric {
  id: MetricId;
  label: string;
  cur: number;
  opt: number;
  format: (value: number) => string;
  delta: (cur: number, opt: number) => string;
}

const pct = (cur: number, opt: number) => {
  if (cur === 0) return '0%';
  const change = Math.round(((opt - cur) / cur) * 100);
  return `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}%`;
};

export function mountRoiSimulator(section: HTMLElement): void {
  const inputs = section.querySelector<HTMLFieldSetElement>('#cm-roi-form');
  const svg = section.querySelector<SVGSVGElement>('#roi-chart');
  const table = section.querySelector<HTMLTableElement>('#roi-table');
  const kpiConv = section.querySelector<HTMLElement>('#roi-kpi-conv');
  const kpiRev = section.querySelector<HTMLElement>('#roi-kpi-rev');
  const status = section.querySelector<HTMLElement>('#roi-status');
  if (!inputs || !svg || !table) return;
  const field = (id: string) => section.querySelector<HTMLInputElement>(`#${id}`);
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('[data-roi-metric]'));

  let metrics: Metric[] = [];
  let summary = '';

  const compute = () => {
    const visits = readNumber(field('roi-visits'), 20000);
    const conv = readNumber(field('roi-conv'), 1.8);
    const ticket = readNumber(field('roi-ticket'), 850);
    const lcpCur = readNumber(field('roi-lcp-cur'), 4.8);
    const lcpOpt = readNumber(field('roi-lcp-opt'), 1.4);
    const bCur = bounceIncrease(lcpCur);
    const bOpt = bounceIncrease(lcpOpt);
    const lift = Math.min((1 + bCur / 100) / (1 + bOpt / 100), 1.6);
    const extraConv = (visits * conv * (lift - 1)) / 100;
    const extraRev = extraConv * ticket;

    const seconds = (v: number) => `${num(v, 1)} s`;
    metrics = [
      {
        id: 'ttfb',
        label: 'TTFB',
        cur: readNumber(field('roi-ttfb-cur'), 820),
        opt: readNumber(field('roi-ttfb-opt'), 90),
        format: (v) => `${num(v)} ms`,
        delta: pct,
      },
      { id: 'lcp', label: 'LCP', cur: lcpCur, opt: lcpOpt, format: seconds, delta: pct },
      {
        id: 'transfer',
        label: 'Slow 4G',
        cur: transferSeconds(readNumber(field('roi-kb-cur'), 3200)),
        opt: transferSeconds(readNumber(field('roi-kb-opt'), 420)),
        format: seconds,
        delta: pct,
      },
      {
        id: 'bounce',
        label: 'Rejeição',
        cur: bCur,
        opt: bOpt,
        format: (v) => `+${num(v)}%`,
        delta: (c, o) => {
          const d = Math.round(o - c);
          return `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)} p.p.`;
        },
      },
    ];

    const sign = extraConv < 0 ? '−' : '+';
    if (kpiConv) kpiConv.textContent = `${sign}${num(Math.abs(extraConv))}`;
    if (kpiRev) kpiRev.textContent = `${sign}${brl.format(Math.abs(extraRev))}`;
    summary = `Estimativa: ${sign}${num(Math.abs(extraConv))} conversões e ${sign}${brl.format(
      Math.abs(extraRev),
    )} por mês com LCP de ${num(lcpCur, 1)} s para ${num(lcpOpt, 1)} s.`;

    for (const row of rows) {
      const metric = metrics.find((m) => m.id === row.dataset.roiMetric);
      const cells = row.querySelectorAll('td');
      if (!metric || cells.length < 3) continue;
      cells[0].textContent = metric.format(metric.cur);
      cells[1].textContent = metric.format(metric.opt);
      cells[2].textContent = metric.delta(metric.cur, metric.opt);
    }
  };

  const el = <K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs: Record<string, string | number>,
    parent: Element,
  ) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    parent.append(node);
    return node;
  };

  // Barra ancorada na linha de base com a ponta de dados arredondada (4 px).
  const barPath = (x: number, y: number, w: number, h: number) => {
    const r = Math.min(4, w / 2, h / 2);
    if (w <= 0) return `M${x},${y}h0v${h}h0z`;
    return `M${x},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${w - r}z`;
  };

  const draw = () => {
    const width = Math.max(280, Math.round(svg.clientWidth || 640));
    const barH = 14;
    const groupH = 20 + barH * 2 + 2 + 18;
    const height = metrics.length * groupH;
    const left = 0;
    const valueSpace = 88;
    const plot = Math.max(80, width - left - valueSpace);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.replaceChildren();

    metrics.forEach((metric, index) => {
      const top = index * groupH;
      const g = el('g', { 'data-roi-metric': metric.id }, svg);
      el('rect', { x: 0, y: top, width, height: groupH, fill: 'transparent' }, g);
      const label = el('text', { x: left, y: top + 13, class: 'cm-chart__metric' }, g);
      label.textContent = metric.label;
      const max = Math.max(metric.cur, metric.opt, 0.0001);
      (
        [
          ['cur', metric.cur, top + 20],
          ['opt', metric.opt, top + 20 + barH + 2],
        ] as const
      ).forEach(([kind, value, y]) => {
        const w = Math.max(value > 0 ? 2 : 0, (value / max) * plot);
        el('path', { d: barPath(left, y, w, barH), class: `cm-bar--${kind}` }, g);
        const text = el('text', { x: left + w + 6, y: y + barH - 2 }, g);
        text.textContent = metric.format(value);
      });
      el(
        'line',
        { x1: left, x2: left, y1: top + 18, y2: top + 20 + barH * 2 + 4, class: 'cm-chart__base' },
        g,
      );
    });
  };

  const focus = (id: string | null) => {
    if (id) svg.dataset.focus = id;
    else delete svg.dataset.focus;
    for (const row of rows) row.toggleAttribute('data-active', row.dataset.roiMetric === id);
  };

  for (const row of rows) {
    row.tabIndex = 0;
    const id = row.dataset.roiMetric ?? null;
    row.addEventListener('pointerenter', () => focus(id));
    row.addEventListener('focus', () => focus(id));
    row.addEventListener('pointerleave', () => focus(null));
    row.addEventListener('blur', () => focus(null));
  }
  svg.addEventListener('pointerover', (event) => {
    const g = (event.target as Element).closest('g[data-roi-metric]');
    focus(g?.getAttribute('data-roi-metric') ?? null);
  });
  svg.addEventListener('pointerleave', () => focus(null));

  inputs.addEventListener('input', () => {
    compute();
    draw();
  });
  inputs.addEventListener('change', () => {
    if (status) status.textContent = summary;
  });
  if ('ResizeObserver' in window) {
    let last = 0;
    new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w && w !== last) {
        last = w;
        draw();
      }
    }).observe(svg);
  }

  compute();
  draw();
}

/* ------------------------------------------------------------------ */
/* Case Study Conversion Theater                                       */
/* ------------------------------------------------------------------ */

let lcpValue = 0;
try {
  new PerformanceObserver((list) => {
    const entries = list.getEntries();
    lcpValue = entries[entries.length - 1]?.startTime ?? lcpValue;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
} catch {
  /* LCP indisponível neste navegador */
}

export function measurePage(): string {
  const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const scripts = resources.filter(
    (r) => r.initiatorType === 'script' || /\.m?js(\?|$)/.test(r.name),
  );
  const bytes = (list: PerformanceResourceTiming[]) =>
    list.reduce((sum, r) => sum + (r.transferSize || r.encodedBodySize || 0), 0);
  const kb = (b: number) => `${num(b / 1024, 1)} kB`;
  const lcp = lcpValue
    ? ` · LCP ${num(lcpValue / 1000, 2)} s`
    : ' · LCP não informado por este navegador';
  return `${resources.length} recursos (${kb(bytes(resources))}) · ${scripts.length} arquivos JS (${kb(
    bytes(scripts),
  )})${lcp}. Valores do cache podem aparecer como 0 kB.`;
}

export function mountCaseTheater(section: HTMLElement): void {
  const caseButtons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-cm-case]'));
  const panels = Array.from(section.querySelectorAll<HTMLElement>('[data-cm-case-panel]'));
  const nav = section.querySelector<HTMLElement>('.cm-theater__nav');
  const prev = section.querySelector<HTMLButtonElement>('#cm-step-prev');
  const next = section.querySelector<HTMLButtonElement>('#cm-step-next');
  const stepStatus = section.querySelector<HTMLElement>('#cm-step-status');
  const dialog = section.querySelector<HTMLDialogElement>('#cm-dialog');
  const dialogForm = section.querySelector<HTMLFormElement>('#cm-dialog-form');
  const dialogCase = section.querySelector<HTMLElement>('#cm-dialog-case');
  const dialogName = section.querySelector<HTMLInputElement>('#cm-dialog-name');
  const dialogMessage = section.querySelector<HTMLTextAreaElement>('#cm-dialog-message');
  const dialogStatus = section.querySelector<HTMLElement>('#cm-dialog-status');

  let activeCase = caseButtons[0]?.dataset.cmCase ?? 'ds';
  let step = 0;

  const panel = () => panels.find((p) => p.dataset.cmCasePanel === activeCase);
  const steps = () => Array.from(panel()?.querySelectorAll<HTMLLIElement>('.cm-steps > li') ?? []);

  const renderSteps = (moveFocus = false) => {
    const list = steps();
    list.forEach((li, index) => {
      li.hidden = index > step;
    });
    const current = list[step];
    const title = current?.querySelector('h4')?.textContent ?? '';
    if (stepStatus) stepStatus.textContent = `Etapa ${step + 1} de ${list.length} · ${title}`;
    if (prev) prev.disabled = step === 0;
    if (next) next.disabled = step >= list.length - 1;
    if (moveFocus && current) {
      current.tabIndex = -1;
      current.focus({ preventScroll: false });
    }
  };

  const selectCase = (id: string) => {
    activeCase = id;
    step = 0;
    for (const button of caseButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.cmCase === id));
    }
    for (const p of panels) p.hidden = p.dataset.cmCasePanel !== id;
    renderSteps();
  };

  for (const button of caseButtons) {
    button.addEventListener('click', () => selectCase(button.dataset.cmCase ?? 'ds'));
  }
  prev?.addEventListener('click', () => {
    step = Math.max(0, step - 1);
    renderSteps();
  });
  next?.addEventListener('click', () => {
    step = Math.min(steps().length - 1, step + 1);
    renderSteps(true);
  });

  for (const button of section.querySelectorAll<HTMLButtonElement>('[data-cm-measure]')) {
    button.hidden = false;
    const out = button.parentElement?.querySelector<HTMLElement>('[data-cm-measure-out]');
    button.addEventListener('click', () => {
      if (out) out.textContent = measurePage();
    });
  }

  let opener: HTMLElement | null = null;
  for (const link of section.querySelectorAll<HTMLAnchorElement>('[data-cm-dialog-open]')) {
    link.addEventListener('click', (event) => {
      if (!dialog || typeof dialog.showModal !== 'function') return;
      event.preventDefault();
      opener = link;
      const caseTitle = panel()?.querySelector('h3')?.textContent ?? 'Case';
      if (dialogCase) dialogCase.textContent = `Case: ${caseTitle}`;
      if (dialogMessage && !dialogMessage.value) {
        dialogMessage.value = `Olá, Thiago! Vi o case ${caseTitle} no Commerce Studio e quero conversar sobre um projeto parecido.`;
      }
      if (dialogStatus) dialogStatus.textContent = '';
      dialog.showModal();
      dialogName?.focus();
    });
  }

  section
    .querySelector<HTMLButtonElement>('[data-cm-dialog-close]')
    ?.addEventListener('click', () => dialog?.close());
  dialog?.addEventListener('close', () => opener?.focus());

  dialogForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!dialogForm.checkValidity()) {
      dialogForm.reportValidity();
      if (dialogStatus)
        dialogStatus.textContent = 'Preencha o nome e uma mensagem com 10 caracteres ou mais.';
      return;
    }
    const via =
      (event.submitter as HTMLButtonElement | null)?.value === 'email' ? 'email' : 'whatsapp';
    const name = dialogName?.value.trim() ?? '';
    const caseTitle = panel()?.querySelector('h3')?.textContent ?? 'Case';
    const body = `${dialogMessage?.value.trim() ?? ''}\n\n— ${name}`;
    const url = via === 'email' ? mailUrl(`Case ${caseTitle}`, body) : whatsappUrl(body);
    window.open(url, '_blank', 'noopener');
    dialog?.close();
    if (stepStatus) {
      stepStatus.textContent = `Mensagem sobre ${caseTitle} preparada ${
        via === 'email' ? 'no e-mail' : 'no WhatsApp'
      }.`;
    }
  });

  if (nav) nav.hidden = false;
  selectCase(activeCase);
}
