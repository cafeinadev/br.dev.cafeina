// Testes do parser determinístico de voz em pt-BR (Laje, Energia Solar e Real Estate).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attachVoiceInput,
  parseVoiceEstate,
  parseVoiceSlab,
  parseVoiceSolar,
  voiceFeedback,
} from '../apps/lab/voice-parser.ts';

test('parseVoiceSlab entende números por extenso, e meio, altura e sinônimos', () => {
  const a = parseVoiceSlab('laje de cinco por quatro em isopor');
  assert.equal(a.span, 5);
  assert.equal(a.width, 4);
  assert.equal(a.filling, 'eps');
  assert.equal(a.height, undefined);
  assert.ok(a.matchedSummary.includes('EPS'));

  const b = parseVoiceSlab('seis por três e meio com altura de dezesseis em cerâmica');
  assert.equal(b.span, 6);
  assert.equal(b.width, 3.5);
  assert.equal(b.height, 16);
  assert.equal(b.filling, 'ceramica');

  const c = parseVoiceSlab('4,2m x 5,5m altura 20 tijolo');
  assert.equal(c.span, 4.2);
  assert.equal(c.width, 5.5);
  assert.equal(c.height, 20);
  assert.equal(c.filling, 'ceramica');

  const d = parseVoiceSlab('quatro vírgula cinco por dois e meia 12 cm lajota');
  assert.equal(d.span, 4.5);
  assert.equal(d.width, 2.5);
  assert.equal(d.height, 12);
  assert.equal(d.filling, 'ceramica');
});

test('parseVoiceSlab faz clamp seguro e arredonda para 0,1 m', () => {
  const hi = parseVoiceSlab('laje 9 por 12 altura vinte e dois eps');
  assert.equal(hi.span, 6);
  assert.equal(hi.width, 8);
  assert.equal(hi.height, 20);
  assert.equal(hi.filling, 'eps');

  const lo = parseVoiceSlab('1 por 1,2 com 10 cm');
  assert.equal(lo.span, 2);
  assert.equal(lo.width, 2);
  assert.equal(lo.height, 12);

  const partial = parseVoiceSlab('vão de quatro e meio');
  assert.equal(partial.span, 4.5);
  assert.equal(partial.width, undefined);

  const dec = parseVoiceSlab('largura 3.46');
  assert.equal(dec.width, 3.5);
});

test('parseVoiceSlab ignora entradas vazias ou ruidosas', () => {
  const empty = parseVoiceSlab('   ');
  assert.equal(empty.matchedSummary, '');
  assert.equal(empty.span, undefined);
  assert.equal(empty.filling, undefined);

  const noisy = parseVoiceSlab('bom dia tudo bem com você?');
  assert.equal(noisy.matchedSummary, '');
  assert.equal(noisy.height, undefined);
});

test('parseVoiceSolar entende contas por extenso, milhares, orientação, inclinação e telhado', () => {
  const a = parseVoiceSolar('conta de oitocentos reais telhado norte');
  assert.equal(a.billBrl, 800);
  assert.equal(a.orientation, 'norte');
  assert.equal(a.tiltDeg, undefined);

  const b = parseVoiceSolar('conta de mil e duzentos face leste inclinação vinte');
  assert.equal(b.billBrl, 1200);
  assert.equal(b.orientation, 'leste');
  assert.equal(b.tiltDeg, 20);

  const c = parseVoiceSolar('telhado dez por oito face nordeste');
  assert.equal(c.roofWidth, 10);
  assert.equal(c.roofLength, 8);
  assert.equal(c.orientation, 'nordeste');
  assert.equal(c.billBrl, undefined);

  const d = parseVoiceSolar('fatura de R$ 1.550,00 face noroeste 18 graus');
  assert.equal(d.billBrl, 1550);
  assert.equal(d.orientation, 'noroeste');
  assert.equal(d.tiltDeg, 18);

  const e = parseVoiceSolar('conta de dois mil e quinhentos no poente');
  assert.equal(e.billBrl, 2500);
  assert.equal(e.orientation, 'oeste');
});

test('parseVoiceSolar faz clamp seguro e não confunde preposição "no" com noroeste', () => {
  const clamped = parseVoiceSolar('conta de 9000 reais inclinação 45 telhado 30 por 2');
  assert.equal(clamped.billBrl, 5000);
  assert.equal(clamped.tiltDeg, 30);
  assert.equal(clamped.roofWidth, 20);
  assert.equal(clamped.roofLength, 4);

  const low = parseVoiceSolar('conta de 50 reais 5 graus');
  assert.equal(low.billBrl, 150);
  assert.equal(low.tiltDeg, 10);

  const prep = parseVoiceSolar('conta de luz no valor de trezentos e cinquenta');
  assert.equal(prep.billBrl, 350);
  assert.equal(prep.orientation, undefined);

  const noisy = parseVoiceSolar('teste sem parâmetros');
  assert.equal(noisy.matchedSummary, '');
});

test('parseVoiceEstate entende finalidade, região, tipo e quartos', () => {
  const a = parseVoiceEstate('apartamento três quartos litoral sul');
  assert.equal(a.tipo, 'apartamento');
  assert.equal(a.quartos, 3);
  assert.equal(a.regiao, 'litoral-sul');
  assert.equal(a.finalidade, undefined);

  const b = parseVoiceEstate('casa para alugar no agreste');
  assert.equal(b.tipo, 'casa');
  assert.equal(b.finalidade, 'alugar');
  assert.equal(b.regiao, 'agreste');
  assert.equal(b.quartos, undefined);

  const c = parseVoiceEstate('comprar em recife');
  assert.equal(c.finalidade, 'comprar');
  assert.equal(c.regiao, 'rmr');

  const d = parseVoiceEstate('terreno em petrolina');
  assert.equal(d.tipo, 'terreno');
  assert.equal(d.regiao, 'sertao');

  const e = parseVoiceEstate('apartamento com cinco quartos em caruaru');
  assert.equal(e.quartos, 4);
  assert.equal(e.regiao, 'agreste');

  const f = parseVoiceEstate('apto 2 ou mais dormitórios olinda aluguel');
  assert.equal(f.tipo, 'apartamento');
  assert.equal(f.quartos, 2);
  assert.equal(f.regiao, 'rmr');
  assert.equal(f.finalidade, 'alugar');

  const empty = parseVoiceEstate('');
  assert.equal(empty.matchedSummary, '');
});

test('attachVoiceInput mantém botão oculto quando Web Speech API não existe', () => {
  const fakeButton = { hidden: false, textContent: 'Falar' };
  const ok = attachVoiceInput(
    fakeButton,
    () => {},
    () => {},
  );
  assert.equal(ok, false);
  assert.equal(fakeButton.hidden, true);
  assert.equal(
    attachVoiceInput(
      null,
      () => {},
      () => {},
    ),
    false,
  );
});

test('feedback distingue os campos aplicados dos pedidos sem correspondência', () => {
  const slab = parseVoiceSlab('cinco por quatro, altura de trinta e dois, enchimento de madeira');
  assert.deepEqual(slab.unrecognizedFields, ['altura', 'enchimento']);
  assert.equal(slab.span, 5);
  assert.equal(slab.height, undefined);
  assert.match(voiceFeedback(slab), /Não reconheci: altura, enchimento/);
  const solar = parseVoiceSolar('conta de mil duzentos e cinquenta, telhado sul, inclinação baixa');
  assert.deepEqual(solar.unrecognizedFields, ['orientação', 'inclinação']);
  assert.equal(solar.billBrl, 1250);
  const estate = parseVoiceEstate('sala comercial no bairro de Casa Forte, muitos quartos');
  assert.equal(estate.tipo, 'comercial');
  assert.equal(estate.regiao, 'rmr');
  assert.deepEqual(estate.unrecognizedFields, ['quartos']);
});

test('valores solares anunciados respeitam os passos dos controles de conta e telhado', () => {
  const a = parseVoiceSolar('conta de 840 reais e telhado de 7,4 por 6,2.');
  assert.equal(a.billBrl, 850);
  assert.equal(a.roofWidth, 7.5);
  assert.equal(a.roofLength, 6);
  assert.match(a.matchedSummary, /850.*7,5.*6,0/);
});

test('sem permissão de voz, o botão permite uma nova tentativa e ignora sessões antigas', () => {
  const old = globalThis.window;
  const sessions = [];
  class Mock {
    start() {
      sessions.push(this);
      this.onstart();
    }
  }
  globalThis.window = { webkitSpeechRecognition: Mock };
  try {
    const button = {
      textContent: 'Buscar por voz',
      setAttribute(name, value) {
        this[name] = value;
      },
      addEventListener(_, cb) {
        this.click = cb;
      },
    };
    const messages = [];
    const words = [];
    attachVoiceInput(
      button,
      (text) => words.push(text),
      (text) => messages.push(text),
    );
    assert.equal(sessions.length, 0);
    button.click();
    assert.equal(sessions[0].lang, 'pt-BR');
    sessions[0].onerror({ error: 'not-allowed' });
    assert.match(messages.at(-1), /negada/);
    assert.equal(button['aria-pressed'], 'false');
    button.click();
    sessions[0].onend();
    sessions[0].onresult({ results: [[{ transcript: 'antiga' }]] });
    sessions[1].onresult({ results: [[{ transcript: 'casa' }]] });
    sessions[1].onend();
    assert.deepEqual(words, ['casa']);
    assert.equal(button.textContent, 'Buscar por voz');
  } finally {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  }
});
