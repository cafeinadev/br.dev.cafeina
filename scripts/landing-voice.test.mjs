// Testes do parser determinístico de briefing por voz pt-BR da Landing 4.0.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountLandingVoice, parseLandingVoiceBrief } from '../apps/landing/landing-voice.ts';

test('parseLandingVoiceBrief entende frase completa de locação em Caruaru com PDF e WhatsApp', () => {
  const parsed = parseLandingVoiceBrief(
    'Tenho uma locadora de equipamentos em Caruaru e quero orçamento em PDF e WhatsApp',
  );
  assert.equal(parsed.segment, 'locacao');
  assert.equal(parsed.city, 'Caruaru');
  assert.equal(parsed.motor, 'pdf'); // PDF tem prioridade sobre WhatsApp
  assert.equal(parsed.businessName, undefined);
  assert.match(parsed.matchedSummary, /Locação/);
  assert.match(parsed.matchedSummary, /Caruaru/);
  assert.match(parsed.matchedSummary, /PDF/);
  assert.equal(parsed.unmatchedHint, undefined);
});

test('parseLandingVoiceBrief prioriza motores corretamente (pdf > simulador > cotacao > whatsapp)', () => {
  assert.equal(parseLandingVoiceBrief('quero proposta para assinar no WhatsApp').motor, 'pdf');
  assert.equal(parseLandingVoiceBrief('calculadora e carrinho de cotação').motor, 'simulador');
  assert.equal(parseLandingVoiceBrief('quero simulador solar').motor, 'simulador');
  assert.equal(parseLandingVoiceBrief('lista de equipamentos com carrinho B2B').motor, 'cotacao');
  assert.equal(parseLandingVoiceBrief('cotação rápida pelo zap').motor, 'cotacao');
  assert.equal(parseLandingVoiceBrief('atendimento direto no WhatsApp').motor, 'whatsapp');
  assert.equal(parseLandingVoiceBrief('falar no zap').motor, 'whatsapp');
});

test('parseLandingVoiceBrief detecta todos os segmentos em pt-BR natural', () => {
  assert.equal(parseLandingVoiceBrief('aluguel de andaimes e betoneira').segment, 'locacao');
  assert.equal(parseLandingVoiceBrief('gerador para evento').segment, 'locacao');
  assert.equal(parseLandingVoiceBrief('construtora de laje e obra').segment, 'construcao');
  assert.equal(parseLandingVoiceBrief('escritório de engenharia').segment, 'construcao');
  assert.equal(parseLandingVoiceBrief('imobiliária de apartamentos').segment, 'imobiliario');
  assert.equal(parseLandingVoiceBrief('corretor de imóveis em Olinda').segment, 'imobiliario');
  assert.equal(parseLandingVoiceBrief('empresa de energia solar fotovoltaica').segment, 'solar');
  assert.equal(parseLandingVoiceBrief('instalação de painel solar').segment, 'solar');
  assert.equal(parseLandingVoiceBrief('minha cafeteria e loja física').segment, 'comercio');
  assert.equal(parseLandingVoiceBrief('clínica e consultório odontológico').segment, 'servicos');
  assert.equal(parseLandingVoiceBrief('escritório de advocacia').segment, 'servicos');
});

test('parseLandingVoiceBrief detecta cidades de PE/BR e fallback "em <Cidade>" sem falsos positivos em preposições', () => {
  assert.equal(parseLandingVoiceBrief('obra em Recife').city, 'Recife');
  assert.equal(parseLandingVoiceBrief('loja em Jaboatão dos Guararapes').city, 'Jaboatão dos Guararapes');
  assert.equal(parseLandingVoiceBrief('serviços em Jaboatão').city, 'Jaboatão');
  assert.equal(parseLandingVoiceBrief('energia solar em Petrolina').city, 'Petrolina');
  assert.equal(parseLandingVoiceBrief('empresa em São Paulo').city, 'São Paulo');
  assert.equal(parseLandingVoiceBrief('clínica em João Pessoa').city, 'João Pessoa');
  assert.equal(parseLandingVoiceBrief('construtora em Belo Horizonte').city, 'Belo Horizonte');
  assert.equal(parseLandingVoiceBrief('locadora em Maceió').city, 'Maceió');
  assert.equal(parseLandingVoiceBrief('imobiliária em Brasília').city, 'Brasília');
  assert.equal(parseLandingVoiceBrief('obra em Cabo de Santo Agostinho').city, 'Cabo de Santo Agostinho');
  assert.equal(parseLandingVoiceBrief('obra no Cabo').city, 'Cabo');
  assert.equal(parseLandingVoiceBrief('loja em Cabo Frio').city, 'Cabo Frio');
  assert.equal(parseLandingVoiceBrief('estou em Campinas com loja').city, 'Campinas');
  assert.equal(parseLandingVoiceBrief('empresa em Vitória da Conquista').city, 'Vitória da Conquista');

  // Falsos positivos que NÃO podem virar cidade:
  assert.equal(parseLandingVoiceBrief('quero orçamento em PDF').city, undefined);
  assert.equal(parseLandingVoiceBrief('foco em vendas e resultado em tempo real').city, undefined);
  assert.equal(parseLandingVoiceBrief('aluguel de cabo de aço').city, undefined);
  assert.equal(parseLandingVoiceBrief('feliz natal para todos').city, undefined);
  assert.equal(parseLandingVoiceBrief('site em construção em breve').city, undefined);
  assert.equal(parseLandingVoiceBrief('atendimento em contato direto em linha').city, undefined);
});

test('parseLandingVoiceBrief detecta estilo visual e extras sem falso positivo conversacional', () => {
  const full = parseLandingVoiceBrief(
    'construtora em Recife no estilo noturno com foto da fachada, recado de voz e agentes de borda com SEO para IA',
  );
  assert.equal(full.style, 'noturno');
  assert.deepEqual(full.extras, ['fachada-ia', 'voz-audio', 'agentes-edge']);

  assert.equal(parseLandingVoiceBrief('quero visual claro e minimalista').style, 'arquitetonico');
  assert.equal(parseLandingVoiceBrief('estilo industrial alto contraste').style, 'industrial');
  // "deixar claro" é expressão conversacional, não estilo visual
  assert.equal(parseLandingVoiceBrief('quero deixar claro que entrego rápido').style, undefined);
});

test('parseLandingVoiceBrief extrai nome da empresa de padrões comuns sem capturar descrições', () => {
  assert.equal(
    parseLandingVoiceBrief('tenho uma empresa chamada LocaForte em Caruaru').businessName,
    'LocaForte',
  );
  assert.equal(
    parseLandingVoiceBrief('meu negócio é Café do Brejo e quero WhatsApp').businessName,
    'Café do Brejo',
  );
  assert.equal(
    parseLandingVoiceBrief('minha locadora Atlas Máquinas em Recife').businessName,
    'Atlas Máquinas',
  );
  assert.equal(
    parseLandingVoiceBrief('loja Solar Norte com simulador em Olinda').businessName,
    'Solar Norte',
  );
  // Não deve confundir descrição genérica com nome
  assert.equal(
    parseLandingVoiceBrief('minha locadora de equipamentos em Caruaru').businessName,
    undefined,
  );
  assert.equal(parseLandingVoiceBrief('loja física em Recife').businessName, undefined);
});

test('parseLandingVoiceBrief lida com entradas parciais, vazias e ruidosas sem lançar exceções', () => {
  const empty = parseLandingVoiceBrief('   ');
  assert.equal(empty.matchedSummary, '');
  assert.equal(empty.raw, '');
  assert.ok(empty.unmatchedHint);

  const noisy = parseLandingVoiceBrief('oi tudo bem obrigado bom dia');
  assert.equal(noisy.matchedSummary, '');
  assert.equal(noisy.segment, undefined);
  assert.equal(noisy.city, undefined);
  assert.equal(noisy.motor, undefined);
  assert.ok(noisy.unmatchedHint);

  const partial = parseLandingVoiceBrief('quero uma calculadora solar');
  assert.equal(partial.segment, 'solar');
  assert.equal(partial.motor, 'simulador');
  assert.equal(partial.city, undefined);
  assert.match(partial.unmatchedHint ?? '', /cidade/i);
});

test('mountLandingVoice é idempotente, oculta ditado sem API e avisa sem MediaRecorder', async () => {
  const mkEl = (extra = {}) => {
    const listeners = {};
    return {
      hidden: false,
      disabled: false,
      textContent: '',
      style: {},
      setAttribute(name, value) {
        this[name] = value;
      },
      removeAttribute(name) {
        delete this[name];
      },
      addEventListener(ev, fn) {
        listeners[ev] = fn;
      },
      querySelector() {
        return null;
      },
      click() {
        return listeners.click?.();
      },
      ...extra,
    };
  };

  const els = {
    '#proto-voice-dictate': mkEl({ textContent: 'Ditar briefing' }),
    '#proto-voice-summary': mkEl(),
    '#proto-voice-record': mkEl(),
    '#proto-voice-stop': mkEl(),
    '#proto-voice-timer': mkEl(),
    '#proto-voice-meter': mkEl(),
    '#proto-voice-audio': mkEl(),
    '#proto-voice-download': mkEl(),
    '#proto-voice-reset': mkEl(),
  };

  const announced = [];
  const root = {
    dataset: {},
    querySelector(sel) {
      return els[sel] ?? null;
    },
  };
  const controller = {
    root,
    getState() {
      return {};
    },
    getQuote() {
      return {};
    },
    applyVoice() {},
    setFacade() {},
    setVoiceNote() {},
    announce(msg) {
      announced.push(msg);
    },
    withTransition(fn) {
      fn();
    },
  };

  mountLandingVoice(controller);
  assert.equal(root.dataset.voiceMounted, 'true');
  assert.equal(els['#proto-voice-dictate'].hidden, true);

  // Idempotente: chamar novamente não duplica listeners nem quebra
  mountLandingVoice(controller);
  els['#proto-voice-record'].click();
  await new Promise((r) => setTimeout(r, 10));
  assert.match(els['#proto-voice-summary'].textContent, /não suportada/i);
  assert.match(announced.at(-1) ?? '', /não suportada/i);
});

test('mountLandingVoice permite retry após permissão negada no ditado', () => {
  const prevWindow = globalThis.window;
  const sessions = [];
  class MockSpeech {
    start() {
      sessions.push(this);
      this.onstart?.();
    }
    stop() {
      this.onend?.();
    }
  }
  const windowListeners = {};
  globalThis.window = {
    SpeechRecognition: MockSpeech,
    addEventListener(ev, fn) {
      windowListeners[ev] = fn;
    },
  };

  try {
    const mkBtn = (label) => {
      const listeners = {};
      return {
        hidden: true,
        disabled: false,
        textContent: label,
        setAttribute(k, v) {
          this[k] = v;
        },
        addEventListener(ev, fn) {
          listeners[ev] = fn;
        },
        click() {
          listeners.click?.();
        },
      };
    };
    const dictateBtn = mkBtn('Ditar briefing');
    const summaryEl = { textContent: '' };
    const applied = [];
    const announced = [];
    const els = {
      '#proto-voice-dictate': dictateBtn,
      '#proto-voice-summary': summaryEl,
    };
    mountLandingVoice({
      root: {
        dataset: {},
        querySelector: (sel) => els[sel] ?? null,
      },
      getState: () => ({}),
      getQuote: () => ({}),
      applyVoice: (p) => applied.push(p),
      setFacade: () => {},
      setVoiceNote: () => {},
      announce: (m) => announced.push(m),
      withTransition: (fn) => fn(),
    });

    assert.equal(dictateBtn.hidden, false);
    assert.equal(dictateBtn['aria-pressed'], 'false');
    dictateBtn.click();
    assert.equal(sessions[0].lang, 'pt-BR');
    assert.equal(dictateBtn['aria-pressed'], 'true');
    sessions[0].onerror({ error: 'not-allowed' });
    assert.equal(dictateBtn['aria-pressed'], 'false');
    assert.match(summaryEl.textContent, /negada/i);

    // Retry após erro de permissão
    dictateBtn.click();
    sessions[0].onresult({
      results: [[{ transcript: 'sessão antiga ignorada' }]],
    });
    sessions[1].onresult({
      results: [[{ transcript: 'Locadora em Recife com orçamento em PDF' }]],
    });
    sessions[1].onend();

    assert.equal(applied.length, 1);
    assert.equal(applied[0].segment, 'locacao');
    assert.equal(applied[0].city, 'Recife');
    assert.equal(applied[0].motor, 'pdf');
    assert.equal(dictateBtn.textContent, 'Ditar briefing');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});
