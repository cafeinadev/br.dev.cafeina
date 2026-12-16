import { readToken } from '../../src/shared/token-values';
import bravoDetailSrc from './media/industrial/bravo-detail.webp';
import bravoWideSrc from './media/industrial/bravo-wide.webp';
import megaDetailSrc from './media/industrial/mega-detail.webp';
import megaWideSrc from './media/industrial/mega-wide.webp';

type IndustrialBrand = 'bravo' | 'mega';
type IndustrialView = 'both' | 'wide' | 'detail';

interface IndustrialPreset {
  id: IndustrialBrand;
  badgeText: string;
  logoSrc: string;
  scaleReadout: string;
  line1: string;
  line2: string;
  lead: string;
  wide: {
    src: string;
    width: number;
    height: number;
    alt: string;
    title: string;
    caption: string;
    meta: string;
  };
  detail: {
    src: string;
    width: number;
    height: number;
    alt: string;
    title: string;
    caption: string;
    meta: string;
  };
  specs: Array<{ title: string; detail: string }>;
  ctaLabel: string;
  ctaHref: string;
  motionLabel: string;
}

const PRESETS: Record<IndustrialBrand, IndustrialPreset> = {
  bravo: {
    id: 'bravo',
    badgeText: 'Bravo Equipamentos · Recife/PE',
    logoSrc: '/brand/portfolio/bravo.webp',
    scaleReadout: "ISO 20' · 6.060 × 2.438 × 2.591 mm · Aço Corten + Painel Termoacústico",
    line1: 'Módulo habitacional',
    line2: 'pronto para obra.',
    lead: 'Direção industrial com corte chanfrado 20 px em aço Corten, movimento horizontal de comporta modular e leitura técnica para locação e venda em Recife.',
    wide: {
      src: bravoWideSrc,
      width: 960,
      height: 640,
      alt: 'Módulo escritório com WC da Bravo Equipamentos em contêiner amarelo com estrutura azul em pátio aberto',
      title: 'Plano aberto · Escritório com WC',
      caption: 'Envoltória externa amarela com longarinas escuras e vãos de esquadria.',
      meta: 'Escala 1:50 · Foto autorizada (bravoequipamentos)',
    },
    detail: {
      src: bravoDetailSrc,
      width: 960,
      height: 960,
      alt: 'Interior climatizado do módulo Bravo com bancada, luminárias LED, ar-condicionado e porta para sanitário',
      title: 'Detalhe construtivo · Revestimento interno',
      caption: 'Painéis termoacústicos brancos, climatização split, iluminação LED e sanitário.',
      meta: 'Detalhe de acabamento · Piso vinílico industrial',
    },
    specs: [
      {
        title: 'Máscara estrutural',
        detail: 'Chanfro geométrico de 20 px simulando travamento de canto ISO.',
      },
      {
        title: 'Barlow Condensed',
        detail: 'Headline técnica auto-hospedada (.woff2, SIL OFL 1.1) + UI em Friends.',
      },
      {
        title: 'Movimento associado',
        detail: 'Abertura lateral sincronizada com viga amarela (.ind-beam-line).',
      },
    ],
    ctaLabel: 'Orçar módulo na Bravo Equipamentos ↗',
    ctaHref: 'https://bravoequipamentos.com/',
    motionLabel: 'abertura de comporta modular + viga estrutural',
  },
  mega: {
    id: 'mega',
    badgeText: 'Mega Equipamentos · Caruaru/PE',
    logoSrc: '/brand/portfolio/megaequip.webp',
    scaleReadout: 'Gerador 5 kVA Monofásico · 220/110 V · Chassi Tubular + Partida Mecânica',
    line1: 'Energia contínua',
    line2: 'no canteiro de obras.',
    lead: 'Composição industrial com corte octogonal 45°, vibração mecânica amortecida no arranque do motor e foco no painel elétrico de 5 kVA em Caruaru e região.',
    wide: {
      src: megaWideSrc,
      width: 960,
      height: 720,
      alt: 'Gerador amarelo 5 kVA da Mega Equipamentos em operação em canteiro de obras com operador usando EPI',
      title: 'Plano aberto · Operação em canteiro',
      caption: 'Gerador de 5 kVA operando em campo ao lado de drenagem de obra.',
      meta: 'Escala real · Operação de campo (mega-equipamentos)',
    },
    detail: {
      src: megaDetailSrc,
      width: 960,
      height: 640,
      alt: 'Vista em três quartos do gerador 5 kVA mostrando chassi preto, rodas e painel de tomadas industriais',
      title: 'Detalhe mecânico · Chassi e painel',
      caption: 'Carenagem amarela de proteção, bloco motor ventilado e tomadas frontais.',
      meta: 'Detalhe de produto · Catálogo 5 kVA monofásico',
    },
    specs: [
      {
        title: 'Chanfro octogonal 45°',
        detail: 'Recorte poligonal de maquinário pesado com leitura limpa em ambos os quadros.',
      },
      {
        title: 'Paleta de segurança',
        detail: 'Amarelo alta visibilidade + grafite #111209 com contraste auditado em AAA.',
      },
      {
        title: 'Impulso de ignição',
        detail: 'Micro-pulso mecânico amortecido e barra de carga na transição da peça.',
      },
    ],
    ctaLabel: 'Cotar locação na Mega Equipamentos ↗',
    ctaHref: 'https://megaequip.com.br/',
    motionLabel: 'pulso mecânico de ignição + carga de telemetria',
  },
};

export function mountIndustrialPilot(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#ind-stage');
  const brandButtons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-ind-brand]'));
  const viewButtons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-ind-view]'));
  const framesWrap = section.querySelector<HTMLElement>('#ind-frames');
  const frames = Array.from(section.querySelectorAll<HTMLElement>('.ind-geo-frame'));
  const beams = Array.from(section.querySelectorAll<HTMLElement>('.ind-beam-line'));
  const headline = section.querySelector<HTMLElement>('#ind-headline');
  const brandLogo = section.querySelector<HTMLImageElement>('#ind-brand-logo');
  const brandName = section.querySelector<HTMLElement>('#ind-brand-name');
  const scaleReadout = section.querySelector<HTMLElement>('#ind-scale-readout');
  const lead = section.querySelector<HTMLElement>('#ind-lead');
  const wideImg = section.querySelector<HTMLImageElement>('#ind-wide-img');
  const wideTitle = section.querySelector<HTMLElement>('#ind-wide-title');
  const wideCaption = section.querySelector<HTMLElement>('#ind-wide-caption');
  const wideMeta = section.querySelector<HTMLElement>('#ind-wide-meta');
  const detailImg = section.querySelector<HTMLImageElement>('#ind-detail-img');
  const detailTitle = section.querySelector<HTMLElement>('#ind-detail-title');
  const detailCaption = section.querySelector<HTMLElement>('#ind-detail-caption');
  const detailMeta = section.querySelector<HTMLElement>('#ind-detail-meta');
  const specsList = section.querySelector<HTMLElement>('#ind-specs');
  const clientCta = section.querySelector<HTMLAnchorElement>('#ind-client-cta');
  const replayBtn = section.querySelector<HTMLButtonElement>('#ind-replay-motion');
  const statusEl = section.querySelector<HTMLElement>('#ind-status');
  const openDialogBtn = section.querySelector<HTMLButtonElement>('#ind-open-dialog');
  const dialog = section.querySelector<HTMLDialogElement>('#ind-spec-dialog');
  const closeDialogBtn = section.querySelector<HTMLButtonElement>('[data-ind-dialog-close]');

  if (!stage || !headline || !framesWrap) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let currentBrand: IndustrialBrand = 'bravo';

  const syncReducedMotion = () => {
    if (replayBtn) {
      replayBtn.disabled = reducedMotion.matches;
    }
    if (reducedMotion.matches && statusEl) {
      statusEl.textContent =
        'Movimento reduzido ativo: máscaras geométricas e especificações exibidas em repouso.';
    }
  };

  const playEquipmentMotion = () => {
    if (reducedMotion.matches) {
      syncReducedMotion();
      return;
    }
    const preset = PRESETS[currentBrand];
    const easing = readToken('--cd-motion-easing-entrance') || 'cubic-bezier(0.16, 1, 0.3, 1)';
    const lines = headline.querySelectorAll<HTMLElement>('.ind-headline__line');

    lines.forEach((line, idx) => {
      line.animate(
        [
          { opacity: 0.2, transform: 'translate3d(-12px, 0, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 360, delay: idx * 75, easing },
      );
    });

    if (currentBrand === 'bravo') {
      frames.forEach((frame, idx) => {
        frame.animate(
          [
            { opacity: 0.35, transform: 'translate3d(-16px, 0, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ],
          { duration: 480, delay: idx * 90, easing },
        );
      });
      beams.forEach((beam, idx) => {
        beam.animate([{ transform: 'scaleX(0.08)' }, { transform: 'scaleX(1)' }], {
          duration: 520,
          delay: idx * 90,
          easing,
        });
      });
    } else {
      frames.forEach((frame, idx) => {
        frame.animate(
          [
            { transform: 'translate3d(0, 0, 0) scale(0.985)' },
            { transform: 'translate3d(0, -3px, 0) scale(1.012)' },
            { transform: 'translate3d(0, 2px, 0) scale(0.996)' },
            { transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          { duration: 420, delay: idx * 80, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
        );
      });
      beams.forEach((beam, idx) => {
        beam.animate([{ transform: 'scaleX(0.18)' }, { transform: 'scaleX(1)' }], {
          duration: 420,
          delay: idx * 80,
          easing,
        });
      });
    }

    if (statusEl) {
      statusEl.textContent = `${preset.badgeText} · ${preset.motionLabel}.`;
    }
  };

  const applyBrand = (brand: IndustrialBrand, triggerMotion = true) => {
    currentBrand = brand;
    const preset = PRESETS[brand];
    stage.dataset.brand = brand;

    brandButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.indBrand === brand));
    });

    if (brandLogo) brandLogo.src = preset.logoSrc;
    if (brandName) brandName.textContent = preset.badgeText;
    if (scaleReadout) scaleReadout.textContent = preset.scaleReadout;
    if (lead) lead.textContent = preset.lead;

    const lineSpans = headline.querySelectorAll<HTMLElement>('.ind-headline__line');
    if (lineSpans[0]) lineSpans[0].textContent = preset.line1;
    if (lineSpans[1]) lineSpans[1].textContent = preset.line2;

    if (wideImg) {
      wideImg.src = preset.wide.src;
      wideImg.width = preset.wide.width;
      wideImg.height = preset.wide.height;
      wideImg.alt = preset.wide.alt;
    }
    if (wideTitle) wideTitle.textContent = preset.wide.title;
    if (wideCaption) wideCaption.textContent = preset.wide.caption;
    if (wideMeta) wideMeta.textContent = preset.wide.meta;

    if (detailImg) {
      detailImg.src = preset.detail.src;
      detailImg.width = preset.detail.width;
      detailImg.height = preset.detail.height;
      detailImg.alt = preset.detail.alt;
    }
    if (detailTitle) detailTitle.textContent = preset.detail.title;
    if (detailCaption) detailCaption.textContent = preset.detail.caption;
    if (detailMeta) detailMeta.textContent = preset.detail.meta;

    if (specsList) {
      specsList.replaceChildren(
        ...preset.specs.map((spec) => {
          const li = document.createElement('li');
          const strong = document.createElement('strong');
          strong.textContent = spec.title;
          const span = document.createElement('span');
          span.textContent = spec.detail;
          li.append(strong, span);
          return li;
        }),
      );
    }

    if (clientCta) {
      clientCta.textContent = preset.ctaLabel;
      clientCta.href = preset.ctaHref;
    }

    if (triggerMotion) playEquipmentMotion();
  };

  brandButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.indBrand as IndustrialBrand | undefined;
      if (next && PRESETS[next]) applyBrand(next, true);
    });
  });

  viewButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = (btn.dataset.indView as IndustrialView | undefined) ?? 'both';
      framesWrap.dataset.view = view;
      viewButtons.forEach((item) => {
        item.setAttribute('aria-pressed', String(item === btn));
      });
      if (statusEl) {
        statusEl.textContent =
          view === 'both'
            ? 'Exibindo plano aberto e detalhe técnico lado a lado.'
            : view === 'wide'
              ? 'Exibindo plano aberto em escala completa.'
              : 'Exibindo detalhe técnico de materiais.';
      }
    });
  });

  replayBtn?.addEventListener('click', playEquipmentMotion);
  openDialogBtn?.addEventListener('click', () => {
    if (dialog && !dialog.open) dialog.showModal();
  });
  closeDialogBtn?.addEventListener('click', () => dialog?.close());
  dialog?.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });

  reducedMotion.addEventListener('change', syncReducedMotion);
  syncReducedMotion();
}
