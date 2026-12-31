import {
  EXTRA_META,
  MOTOR_META,
  SEGMENT_META,
  computeProtoQuote,
  type FacadeCaptureResult,
  type LandingProtoState,
  type ParsedLandingVoice,
  type ProtoController,
  type ProtoExtra,
  type ProtoMotor,
  type ProtoSegment,
  type ProtoStyle,
  type VoiceRecordingResult,
} from './landing-types.ts';

const VALID_SEGMENTS = new Set<ProtoSegment>([
  'locacao',
  'construcao',
  'imobiliario',
  'solar',
  'comercio',
  'servicos',
]);
const VALID_MOTORS = new Set<ProtoMotor>(['pdf', 'cotacao', 'simulador', 'whatsapp']);
const VALID_STYLES = new Set<ProtoStyle>(['noturno', 'arquitetonico', 'industrial']);
const VALID_EXTRAS = new Set<ProtoExtra>(['fachada-ia', 'voz-audio', 'agentes-edge']);

function hydrateStateFromUrl(): LandingProtoState {
  const params = new URLSearchParams(window.location.search);
  const rawSeg = params.get('segmento') as ProtoSegment | null;
  const rawMotor = params.get('motor') as ProtoMotor | null;
  const rawStyle = params.get('estilo') as ProtoStyle | null;
  const rawExtras = (params.get('extras') ?? '')
    .split(',')
    .map((v) => v.trim() as ProtoExtra)
    .filter((v) => VALID_EXTRAS.has(v));

  return {
    businessName: (params.get('empresa') ?? '').slice(0, 64),
    city: (params.get('cidade') ?? '').slice(0, 48),
    headline: '',
    offer: '',
    contact: '',
    segment: rawSeg && VALID_SEGMENTS.has(rawSeg) ? rawSeg : 'locacao',
    motor: rawMotor && VALID_MOTORS.has(rawMotor) ? rawMotor : 'pdf',
    style: rawStyle && VALID_STYLES.has(rawStyle) ? rawStyle : 'noturno',
    extras: [...new Set(rawExtras)],
    facade: null,
    voiceNote: null,
    voiceTranscript: '',
  };
}

function slugDomain(name: string, fallback: string): string {
  const base = (name.trim() || fallback)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
  return `${base.slice(0, 28) || 'suaempresa'}.com.br`;
}

export function mountLandingPrototyper(root: HTMLElement): ProtoController {
  const form = root.querySelector<HTMLFormElement>('#proto-form');
  const stage = root.querySelector<HTMLElement>('#proto-stage');
  const statusEl = root.querySelector<HTMLElement>('#proto-status');
  const domainEl = root.querySelector<HTMLElement>('#proto-mock-domain');
  const facadeImg = root.querySelector<HTMLImageElement>('#proto-mock-facade-img');
  const badgeEl = root.querySelector<HTMLElement>('#proto-mock-badge');
  const titleEl = root.querySelector<HTMLElement>('#proto-mock-title');
  const offerEl = root.querySelector<HTMLElement>('#proto-mock-offer');
  const proofEl = root.querySelector<HTMLElement>('#proto-mock-proof');
  const motorEl = root.querySelector<HTMLElement>('#proto-mock-motor');
  const ctaEl = root.querySelector<HTMLElement>('#proto-mock-cta');
  const priceEl = root.querySelector<HTMLElement>('#proto-mock-price');
  const totalEl = root.querySelector<HTMLOutputElement>('#proto-total');
  const daysEl = root.querySelector<HTMLOutputElement>('#proto-days');
  const codeEl = root.querySelector<HTMLOutputElement>('#proto-code');
  const itemsEl = root.querySelector<HTMLUListElement>('#proto-items');
  const waLink = root.querySelector<HTMLAnchorElement>('#proto-wa-link');
  const mailLink = root.querySelector<HTMLAnchorElement>('#proto-mail-link');
  const companyInput = root.querySelector<HTMLInputElement>('#proto-company');
  const cityInput = root.querySelector<HTMLInputElement>('#proto-city');
  const offerInput = root.querySelector<HTMLInputElement>('#proto-offer');
  const contactInput = root.querySelector<HTMLInputElement>('#proto-contact');

  const state: LandingProtoState = hydrateStateFromUrl();

  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const withTransition = (mutate: () => void): void => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (typeof doc.startViewTransition === 'function' && !reduceMotion()) {
      doc.startViewTransition(mutate);
    } else {
      mutate();
    }
  };

  const announce = (msg: string): void => {
    if (statusEl) statusEl.textContent = msg;
  };

  const syncForm = (): void => {
    if (!form) return;
    const segRadio = form.querySelector<HTMLInputElement>(
      `input[name="proto-segment"][value="${state.segment}"]`,
    );
    if (segRadio) segRadio.checked = true;
    const motorRadio = form.querySelector<HTMLInputElement>(
      `input[name="proto-motor"][value="${state.motor}"]`,
    );
    if (motorRadio) motorRadio.checked = true;
    const styleRadio = form.querySelector<HTMLInputElement>(
      `input[name="proto-style"][value="${state.style}"]`,
    );
    if (styleRadio) styleRadio.checked = true;

    const selected = new Set(state.extras);
    for (const box of form.querySelectorAll<HTMLInputElement>('input[name="proto-extra"]')) {
      box.checked = selected.has(box.value as ProtoExtra);
    }
    if (companyInput) companyInput.value = state.businessName;
    if (cityInput) cityInput.value = state.city;
    if (offerInput) offerInput.value = state.offer;
    if (contactInput) contactInput.value = state.contact;
  };

  const syncUrl = (shareUrl: string): void => {
    try {
      const target = new URL(shareUrl);
      const current = new URL(window.location.href);
      for (const key of ['empresa', 'cidade', 'segmento', 'motor', 'estilo', 'extras']) {
        const val = target.searchParams.get(key);
        if (val) current.searchParams.set(key, val);
        else current.searchParams.delete(key);
      }
      current.hash = window.location.hash || '#prototipador';
      window.history.replaceState(null, '', `${current.pathname}${current.search}${current.hash}`);
    } catch {
      // ignore invalid URL environments
    }
  };

  const render = (updateUrl = true): void => {
    root.dataset.jsHydrated = 'true';
    const seg = SEGMENT_META[state.segment];
    const motor = MOTOR_META[state.motor];
    const quote = computeProtoQuote(state, window.location.origin);

    if (stage) {
      stage.dataset.style = state.style;
      if (state.facade) {
        stage.style.setProperty('--proto-accent', state.facade.accentHex);
        stage.style.setProperty('--proto-cta-fg', state.facade.ctaTextHex);
      } else {
        stage.style.removeProperty('--proto-accent');
        stage.style.removeProperty('--proto-cta-fg');
      }
    }

    if (facadeImg) {
      if (state.facade) {
        facadeImg.src = state.facade.dataUrl;
        facadeImg.alt = state.facade.sourceLabel;
        facadeImg.hidden = false;
      } else {
        facadeImg.hidden = true;
        facadeImg.removeAttribute('src');
        facadeImg.alt = '';
      }
    }

    const companyLabel = state.businessName.trim() || seg.defaultCompany;
    const cityLabel = state.city.trim() || seg.defaultCity;

    if (domainEl) domainEl.textContent = slugDomain(companyLabel, seg.defaultCompany);
    if (badgeEl) badgeEl.textContent = motor.badge;
    if (titleEl) titleEl.textContent = state.headline.trim() || seg.defaultHeadline;
    if (offerEl) offerEl.textContent = state.offer.trim() || seg.defaultOffer;
    if (proofEl) proofEl.textContent = `${companyLabel} · ${cityLabel} · ${seg.proofLine}`;
    if (motorEl) motorEl.textContent = motor.label;
    if (ctaEl) ctaEl.textContent = seg.ctaLabel;
    if (priceEl) priceEl.textContent = quote.totalFormatted;

    if (totalEl) totalEl.textContent = quote.totalFormatted;
    if (daysEl) daysEl.textContent = `${quote.days} dias úteis`;
    if (codeEl) codeEl.textContent = quote.code;

    if (itemsEl) {
      const frag = document.createDocumentFragment();
      for (const item of quote.items) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = item.label;
        const val = document.createElement('strong');
        val.textContent = item.formatted;
        li.append(label, val);
        frag.appendChild(li);
      }
      itemsEl.replaceChildren(frag);
    }

    const summaryText = [
      `Oi, Thiago! Montei uma prévia no prototipador (${quote.code}).`,
      `Empresa: ${companyLabel} (${cityLabel})`,
      `Segmento: ${seg.label} · Motor: ${motor.label}`,
      `Estimativa: ${quote.totalFormatted} · ${quote.days} dias úteis`,
      state.contact.trim() ? `Contato: ${state.contact.trim()}` : '',
      `Link: ${quote.shareUrl}`,
    ]
      .filter(Boolean)
      .join('\n');

    if (waLink) {
      waLink.href = `https://wa.me/5581997070825?text=${encodeURIComponent(summaryText)}`;
    }
    if (mailLink) {
      mailLink.href = `mailto:contato@cafeina.dev.br?subject=${encodeURIComponent(
        `Proposta ${quote.code} — ${companyLabel}`,
      )}&body=${encodeURIComponent(summaryText)}`;
    }

    if (updateUrl) syncUrl(quote.shareUrl);
  };

  const controller: ProtoController = {
    root,
    getState: () => ({ ...state, extras: [...state.extras] }),
    getQuote: () => computeProtoQuote(state, window.location.origin),
    applyVoice(parsed: ParsedLandingVoice) {
      withTransition(() => {
        if (parsed.businessName) state.businessName = parsed.businessName.slice(0, 64);
        if (parsed.city) state.city = parsed.city.slice(0, 48);
        if (parsed.segment && VALID_SEGMENTS.has(parsed.segment)) state.segment = parsed.segment;
        if (parsed.motor && VALID_MOTORS.has(parsed.motor)) state.motor = parsed.motor;
        if (parsed.style && VALID_STYLES.has(parsed.style)) state.style = parsed.style;
        if (parsed.extras) {
          const merged = new Set<ProtoExtra>(state.extras);
          for (const extra of parsed.extras) {
            if (VALID_EXTRAS.has(extra) && extra in EXTRA_META) merged.add(extra);
          }
          state.extras = [...merged];
        }
        if (parsed.offerSummary) state.offer = parsed.offerSummary.slice(0, 160);
        state.voiceTranscript = parsed.raw;
        syncForm();
        render(true);
      });
      announce(parsed.matchedSummary);
    },
    setFacade(facade: FacadeCaptureResult | null) {
      withTransition(() => {
        state.facade = facade;
        render(false);
      });
      announce(facade ? `Fachada aplicada: ${facade.sourceLabel}.` : 'Foto da fachada removida.');
    },
    setVoiceNote(note: VoiceRecordingResult | null) {
      state.voiceNote = note;
      announce(note ? `Áudio gravado (${note.durationSec}s).` : 'Áudio descartado.');
    },
    announce,
    withTransition,
  };

  if (form) {
    form.addEventListener('change', (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.type !== 'radio' && target.type !== 'checkbox') return;
      withTransition(() => {
        if (target.name === 'proto-segment' && VALID_SEGMENTS.has(target.value as ProtoSegment)) {
          state.segment = target.value as ProtoSegment;
        } else if (target.name === 'proto-motor' && VALID_MOTORS.has(target.value as ProtoMotor)) {
          state.motor = target.value as ProtoMotor;
        } else if (target.name === 'proto-style' && VALID_STYLES.has(target.value as ProtoStyle)) {
          state.style = target.value as ProtoStyle;
        } else if (target.name === 'proto-extra' && VALID_EXTRAS.has(target.value as ProtoExtra)) {
          const next = new Set(state.extras);
          if (target.checked) next.add(target.value as ProtoExtra);
          else next.delete(target.value as ProtoExtra);
          state.extras = [...next];
        }
        render(true);
      });
    });

    const onText = () => {
      if (companyInput) state.businessName = companyInput.value.slice(0, 64);
      if (cityInput) state.city = cityInput.value.slice(0, 48);
      if (offerInput) state.offer = offerInput.value.slice(0, 160);
      if (contactInput) state.contact = contactInput.value.slice(0, 80);
      render(true);
    };
    for (const input of [companyInput, cityInput, offerInput, contactInput]) {
      input?.addEventListener('input', onText);
    }
  }

  syncForm();
  render(false);

  void import('./landing-facade.ts').then((m) => m.mountLandingFacade(controller)).catch(() => {});
  void import('./landing-voice.ts').then((m) => m.mountLandingVoice(controller)).catch(() => {});
  void import('./landing-quote-pdf.ts').then((m) => m.mountLandingQuotePdf(controller)).catch(() => {});

  return controller;
}
