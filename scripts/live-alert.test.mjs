// Testes do painel de alerta instantâneo do vendedor (apps/lab/live-alert.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LEAD_ALERT_CHANNEL,
  formatAlertForWhatsApp,
  isLeadAlertEvent,
  notifyLocalAlert,
  publishLeadAlert,
  requestNotificationPermission,
  subscribeLeadAlerts,
} from '../apps/lab/live-alert.ts';

function sampleEvent(overrides = {}) {
  return {
    id: 'CF-2026-A1B2-1798669394000',
    source: 'commerce',
    code: 'CF-2026-A1B2',
    client: 'Maria Silva',
    contact: 'maria@acme.com.br',
    summary: 'PROPOSTA COMERCIAL — ENGENHARIA DE SOFTWARE',
    total: 'R$ 7.200',
    url: 'https://design-system.cafeina.dev.br/lab/commerce/',
    issuedAt: '2026-12-30T22:23:14.000Z',
    ...overrides,
  };
}

class MockBroadcastChannel {
  static channels = new Map();
  static created = [];

  constructor(name) {
    this.name = name;
    this.listeners = new Set();
    this.closed = false;
    MockBroadcastChannel.created.push(this);
    if (!MockBroadcastChannel.channels.has(name)) {
      MockBroadcastChannel.channels.set(name, new Set());
    }
    MockBroadcastChannel.channels.get(name).add(this);
  }

  addEventListener(type, fn) {
    if (type === 'message') this.listeners.add(fn);
  }

  removeEventListener(type, fn) {
    if (type === 'message') this.listeners.delete(fn);
  }

  postMessage(data) {
    if (this.closed) throw new Error('Channel is closed');
    const peers = MockBroadcastChannel.channels.get(this.name) ?? new Set();
    for (const peer of peers) {
      if (peer === this || peer.closed) continue;
      for (const fn of peer.listeners) fn({ data });
    }
  }

  close() {
    this.closed = true;
    MockBroadcastChannel.channels.get(this.name)?.delete(this);
  }
}

function resetMocks() {
  MockBroadcastChannel.channels.clear();
  MockBroadcastChannel.created.length = 0;
}

test('isLeadAlertEvent valida fontes permitidas e campos obrigatórios', () => {
  for (const source of ['laje', 'solar', 'commerce', 'real-estate', 'landing', 'simulado']) {
    assert.equal(isLeadAlertEvent(sampleEvent({ source })), true);
  }
  assert.equal(isLeadAlertEvent(null), false);
  assert.equal(isLeadAlertEvent('texto'), false);
  assert.equal(isLeadAlertEvent(sampleEvent({ source: 'outro' })), false);
  assert.equal(isLeadAlertEvent(sampleEvent({ code: '' })), false);
  assert.equal(isLeadAlertEvent(sampleEvent({ id: '   ' })), false);
  assert.equal(isLeadAlertEvent(sampleEvent({ total: 7200 })), false);
  assert.equal(isLeadAlertEvent(sampleEvent({ url: '' })), false);
  assert.equal(isLeadAlertEvent(sampleEvent({ contact: '' })), true);
});

test('publishLeadAlert e subscribeLeadAlerts trocam eventos válidos e fecham canais', () => {
  resetMocks();
  const prev = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = MockBroadcastChannel;
  try {
    const received = [];
    const unsub = subscribeLeadAlerts((ev) => received.push(ev));
    const subChannel = MockBroadcastChannel.created[0];
    assert.equal(subChannel.name, LEAD_ALERT_CHANNEL);
    assert.equal(subChannel.closed, false);

    // Payload inválido é ignorado pelo assinante
    subChannel.listeners.forEach((fn) => fn({ data: { broken: true } }));
    assert.equal(received.length, 0);

    // Evento válido é publicado e o canal efêmero é fechado
    const event = sampleEvent({ source: 'laje', code: 'CF-2026-1234' });
    assert.equal(publishLeadAlert(event), true);
    const pubChannel = MockBroadcastChannel.created[1];
    assert.equal(pubChannel.name, LEAD_ALERT_CHANNEL);
    assert.equal(pubChannel.closed, true);

    assert.equal(received.length, 1);
    assert.deepEqual(received[0], event);

    // Evento inválido não é publicado
    assert.equal(publishLeadAlert(sampleEvent({ source: 'invalid' })), false);
    assert.equal(MockBroadcastChannel.created.length, 2);

    // Unsubscribe remove listener e fecha canal
    unsub();
    assert.equal(subChannel.closed, true);
    assert.equal(subChannel.listeners.size, 0);
  } finally {
    globalThis.BroadcastChannel = prev;
  }
});

test('formatAlertForWhatsApp inclui código, origem, cliente, total e URL', () => {
  const text = formatAlertForWhatsApp(sampleEvent({ source: 'solar' }));
  assert.ok(text.includes('CF-2026-A1B2'));
  assert.ok(text.includes('(Solar)'));
  assert.ok(text.includes('Maria Silva'));
  assert.ok(text.includes('maria@acme.com.br'));
  assert.ok(text.includes('R$ 7.200'));
  assert.ok(text.includes('https://design-system.cafeina.dev.br/lab/commerce/'));

  const landingText = formatAlertForWhatsApp(sampleEvent({ source: 'landing' }));
  assert.ok(landingText.includes('(Landing)'));
});

test('fallback seguro quando BroadcastChannel e Notification estão ausentes', async () => {
  const prevBC = globalThis.BroadcastChannel;
  const prevNotif = globalThis.Notification;
  // @ts-expect-error simulating unsupported environment
  globalThis.BroadcastChannel = undefined;
  // @ts-expect-error simulating unsupported environment
  globalThis.Notification = undefined;
  try {
    assert.equal(publishLeadAlert(sampleEvent()), false);
    const unsub = subscribeLeadAlerts(() => {});
    assert.equal(typeof unsub, 'function');
    unsub();
    assert.equal(await requestNotificationPermission(), 'unsupported');
    assert.equal(notifyLocalAlert(sampleEvent()), false);
  } finally {
    globalThis.BroadcastChannel = prevBC;
    globalThis.Notification = prevNotif;
  }
});

test('notifyLocalAlert só dispara com Notification.permission === "granted"', () => {
  const prevNotif = globalThis.Notification;
  const calls = [];
  class MockNotification {
    static permission = 'default';
    constructor(title, options) {
      calls.push({ title, options });
    }
  }
  globalThis.Notification = MockNotification;
  try {
    const ev = sampleEvent();
    assert.equal(notifyLocalAlert(ev), false);
    assert.equal(calls.length, 0);

    MockNotification.permission = 'denied';
    assert.equal(notifyLocalAlert(ev), false);
    assert.equal(calls.length, 0);

    MockNotification.permission = 'granted';
    assert.equal(notifyLocalAlert(ev), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].title, `Novo orçamento ${ev.code}`);
    assert.equal(calls[0].options.tag, ev.code);
    assert.equal(calls[0].options.body, `${ev.client} · ${ev.total} · ${ev.summary}`);
  } finally {
    globalThis.Notification = prevNotif;
  }
});

test('o download publica um único alerta síncrono por proposta e preserva o endereço e a origem', async () => {
  const { downloadProposalPdf } = await import('../apps/lab/proposal-pdf.ts');
  resetMocks();
  const previous = globalThis.BroadcastChannel;
  const doc = globalThis.document;
  globalThis.BroadcastChannel = MockBroadcastChannel;
  let downloads = 0;
  let events = 0;
  globalThis.document = {
    body: { appendChild() {} },
    createElement: () => ({
      click() {
        downloads++;
      },
      remove() {},
    }),
    dispatchEvent: (event) => {
      if (event.type === 'cafeina:pdf') events++;
    },
  };
  const received = [];
  const unsubscribe = subscribeLeadAlerts((event) => received.push(event));
  try {
    for (const source of ['laje', 'solar', 'commerce', 'real-estate', 'landing']) {
      const url = `https://lab.cafeina.dev.br/${source}/?largura=4#config`;
      const sample = sampleEvent({ source, url });
      downloadProposalPdf({
        source,
        filename: 'proposta.pdf',
        title: sample.summary,
        subtitle: 'Teste',
        code: sample.code,
        issuedAt: new Date(sample.issuedAt),
        lead: { name: sample.client, contact: sample.contact },
        summaryPairs: [],
        rows: [],
        totalLabel: 'Total',
        totalValue: sample.total,
        shareUrl: url,
        disclaimer: 'Demonstração.',
      });
      assert.equal(received.length, downloads);
      assert.equal(events, downloads);
      assert.deepEqual(received.at(-1), { ...sample, id: received.at(-1).id });
    }
    assert.equal(received.length, 5);
  } finally {
    unsubscribe();
    globalThis.BroadcastChannel = previous;
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
});
