/**
 * Painel de alerta instantâneo do vendedor em aba aberta (0-DB, sem backend).
 * Usa BroadcastChannel ('cafeina-leads') e Notification API sob permissão explícita.
 */

export const LEAD_ALERT_CHANNEL = 'cafeina-leads';

export type LeadAlertSource = 'laje' | 'solar' | 'commerce' | 'real-estate' | 'landing' | 'simulado';

export interface LeadAlertEvent {
  id: string;
  source: LeadAlertSource;
  code: string;
  client: string;
  contact: string;
  summary: string;
  total: string;
  url: string;
  issuedAt: string;
}

const VALID_SOURCES = new Set<string>([
  'laje',
  'solar',
  'commerce',
  'real-estate',
  'landing',
  'simulado',
]);

const SOURCE_LABEL: Record<LeadAlertSource, string> = {
  laje: 'Laje',
  solar: 'Solar',
  commerce: 'Commerce',
  'real-estate': 'Imóveis',
  landing: 'Landing',
  simulado: 'Simulado',
};

const MAX_FEED_ITEMS = 25;

const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

export function isLeadAlertEvent(value: unknown): value is LeadAlertEvent {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    nonEmpty(r.id) &&
    typeof r.source === 'string' &&
    VALID_SOURCES.has(r.source) &&
    nonEmpty(r.code) &&
    nonEmpty(r.client) &&
    typeof r.contact === 'string' &&
    nonEmpty(r.summary) &&
    nonEmpty(r.total) &&
    nonEmpty(r.url) &&
    nonEmpty(r.issuedAt) &&
    Number.isFinite(Date.parse(r.issuedAt))
  );
}

export function publishLeadAlert(event: LeadAlertEvent): boolean {
  if (typeof BroadcastChannel === 'undefined' || !isLeadAlertEvent(event)) return false;
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(LEAD_ALERT_CHANNEL);
    channel.postMessage(event);
    return true;
  } catch {
    return false;
  } finally {
    try {
      channel?.close();
    } catch {
      /* ignore close errors */
    }
  }
}

export function subscribeLeadAlerts(onEvent: (event: LeadAlertEvent) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(LEAD_ALERT_CHANNEL);
  } catch {
    return () => {};
  }
  const listener = (message: MessageEvent<unknown>) => {
    if (isLeadAlertEvent(message.data)) onEvent(message.data);
  };
  channel.addEventListener('message', listener);
  return () => {
    channel.removeEventListener('message', listener);
    try {
      channel.close();
    } catch {
      /* ignore close errors */
    }
  };
}

export function formatAlertForWhatsApp(event: LeadAlertEvent): string {
  const origin = SOURCE_LABEL[event.source];
  const contactLine = event.contact.trim() ? `Contato: ${event.contact}` : 'Contato: não informado';
  return [
    `*Novo orçamento ${event.code}* (${origin})`,
    `Cliente: ${event.client}`,
    contactLine,
    `Resumo: ${event.summary}`,
    `Total: ${event.total}`,
    `Emitido em: ${event.issuedAt}`,
    `Abrir: ${event.url}`,
  ].join('\n');
}

export async function requestNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result === 'granted' || result === 'denied' || result === 'default' ? result : 'default';
  } catch {
    return 'unsupported';
  }
}

export function notifyLocalAlert(event: LeadAlertEvent): boolean {
  if (
    typeof Notification === 'undefined' ||
    Notification.permission !== 'granted' ||
    !isLeadAlertEvent(event)
  ) {
    return false;
  }
  try {
    new Notification(`Novo orçamento ${event.code}`, {
      body: `${event.client} · ${event.total} · ${event.summary}`,
      tag: event.code,
    });
    return true;
  } catch {
    return false;
  }
}

function safeHref(raw: string): string {
  try {
    const u = new URL(raw, window.location.origin);
    return u.origin === window.location.origin && /^https?:$/.test(u.protocol) ? u.href : '#';
  } catch {
    return '#';
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function makeSimulatedEvent(): LeadAlertEvent {
  const now = new Date();
  const suffix = String(now.getTime() % 10000).padStart(4, '0');
  const code = `CF-${now.getUTCFullYear()}-${suffix}`;
  return {
    id: `${code}-${now.getTime()}`,
    source: 'simulado',
    code,
    client: 'Cliente Demo (Plantão)',
    contact: 'comercial@exemplo.com.br',
    summary: 'PROPOSTA COMERCIAL — ENGENHARIA DE SOFTWARE',
    total: 'R$ 7.200',
    url: window.location.href,
    issuedAt: now.toISOString(),
  };
}

async function copyText(text: string, status: HTMLElement | null, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    if (status) status.textContent = `${label} copiado para a área de transferência.`;
  } catch {
    if (status) status.textContent = `Não foi possível copiar automaticamente (${label}).`;
  }
}

export function mountLiveAlertPanel(section: HTMLElement): void {
  if (section.dataset.plMounted === 'true') return;
  section.dataset.plMounted = 'true';

  const controls = section.querySelector<HTMLElement>('#pl-controls');
  const notifyBtn = section.querySelector<HTMLButtonElement>('#pl-notify-btn');
  const testBtn = section.querySelector<HTMLButtonElement>('#pl-test-btn');
  const clearBtn = section.querySelector<HTMLButtonElement>('#pl-clear-btn');
  const feed = section.querySelector<HTMLElement>('#pl-feed');
  const empty = section.querySelector<HTMLElement>('#pl-empty');
  const status = section.querySelector<HTMLElement>('#pl-status');

  if (controls) controls.hidden = false;

  const syncNotifyLabel = () => {
    if (!notifyBtn) return;
    if (typeof Notification === 'undefined') {
      notifyBtn.textContent = 'Notificações indisponíveis neste navegador';
      notifyBtn.disabled = true;
      return;
    }
    const perm = Notification.permission;
    if (perm === 'granted') {
      notifyBtn.textContent = 'Notificações ativas ✓';
      notifyBtn.setAttribute('aria-pressed', 'true');
    } else if (perm === 'denied') {
      notifyBtn.textContent = 'Notificações bloqueadas no navegador';
      notifyBtn.setAttribute('aria-pressed', 'false');
    } else {
      notifyBtn.textContent = 'Ativar notificações do navegador';
      notifyBtn.setAttribute('aria-pressed', 'false');
    }
  };

  const seenIds = new Set<string>();

  const renderEvent = (event: LeadAlertEvent) => {
    if (!feed || seenIds.has(event.id)) return;
    seenIds.add(event.id);
    notifyLocalAlert(event);
    if (empty) empty.hidden = true;

    const card = document.createElement('article');
    card.className = 'pl-item';
    card.dataset.plSource = event.source;
    card.dataset.plId = event.id;

    const head = document.createElement('div');
    head.className = 'pl-item__head';

    const badge = document.createElement('span');
    badge.className = 'ad-badge';
    badge.textContent = SOURCE_LABEL[event.source];

    const code = document.createElement('strong');
    code.className = 'pl-item__code';
    code.textContent = event.code;

    const time = document.createElement('time');
    time.className = 'pl-item__time';
    time.dateTime = event.issuedAt;
    time.textContent = formatTime(event.issuedAt);

    head.append(badge, code, time);

    const summary = document.createElement('p');
    summary.className = 'pl-item__summary';
    summary.textContent = event.summary;

    const meta = document.createElement('p');
    meta.className = 'pl-item__meta';
    meta.textContent = event.contact.trim() ? `${event.client} · ${event.contact}` : event.client;

    const total = document.createElement('p');
    total.className = 'pl-item__total';
    total.textContent = event.total;

    const actions = document.createElement('div');
    actions.className = 'ad-ctas pl-item__actions';

    const reopen = document.createElement('a');
    reopen.className = 'ad-link';
    reopen.href = safeHref(event.url);
    reopen.target = '_blank';
    reopen.rel = 'noopener';
    reopen.textContent = 'Reabrir orçamento ↗';

    const copyWa = document.createElement('button');
    copyWa.type = 'button';
    copyWa.className = 'ad-btn--ghost';
    copyWa.textContent = 'Copiar WhatsApp';
    copyWa.addEventListener('click', () => {
      void copyText(formatAlertForWhatsApp(event), status, `Texto WhatsApp de ${event.code}`);
    });

    const copyJson = document.createElement('button');
    copyJson.type = 'button';
    copyJson.className = 'ad-btn--ghost';
    copyJson.textContent = 'Copiar JSON';
    copyJson.addEventListener('click', () => {
      void copyText(JSON.stringify(event, null, 2), status, `JSON de ${event.code}`);
    });

    actions.append(reopen, copyWa, copyJson);
    card.append(head, summary, meta, total, actions);
    feed.prepend(card);

    while (feed.children.length > MAX_FEED_ITEMS) {
      const oldest = feed.lastElementChild as HTMLElement;
      seenIds.delete(oldest.dataset.plId!);
      oldest.remove();
    }

    if (status) {
      status.textContent = `Novo alerta recebido: ${event.code} (${SOURCE_LABEL[event.source]}) · ${event.total}.`;
    }
  };

  const unsubscribe = subscribeLeadAlerts(renderEvent);

  window.addEventListener(
    'pagehide',
    (e) => {
      if (!e.persisted) unsubscribe();
    },
    { once: true },
  );

  notifyBtn?.addEventListener('click', async () => {
    const result = await requestNotificationPermission();
    syncNotifyLabel();
    if (!status) return;
    if (result === 'granted') {
      status.textContent = 'Notificações do navegador ativadas para novos orçamentos.';
    } else if (result === 'denied') {
      status.textContent =
        'Permissão negada. Os alertas continuam chegando normalmente no painel desta aba.';
    } else if (result === 'unsupported') {
      status.textContent =
        'Notification API indisponível. O painel continua recebendo eventos via BroadcastChannel.';
    } else {
      status.textContent = 'Permissão de notificação permanece pendente.';
    }
  });

  testBtn?.addEventListener('click', () => {
    const event = makeSimulatedEvent();
    const broadcastOk = publishLeadAlert(event);
    renderEvent(event);
    if (status) {
      const channelNote = broadcastOk ? `canal ${LEAD_ALERT_CHANNEL}` : 'fila local';
      status.textContent = `Alerta simulado ${event.code} enviado (${channelNote}).`;
    }
  });

  clearBtn?.addEventListener('click', () => {
    seenIds.clear();
    if (feed) feed.replaceChildren();
    if (empty) empty.hidden = false;
    if (status) status.textContent = 'Fila de alertas limpa.';
  });

  syncNotifyLabel();
  if (status) {
    status.textContent =
      typeof BroadcastChannel !== 'undefined'
        ? `Escutando o canal "${LEAD_ALERT_CHANNEL}" nesta aba (0 servidor, 0 banco).`
        : 'BroadcastChannel indisponível neste navegador; use “Simular novo orçamento” para testar localmente.';
  }
}
