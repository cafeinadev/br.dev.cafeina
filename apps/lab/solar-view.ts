/**
 * Controlador de Energia Solar 3D (/lab/solar/): entradas, KPIs, tabela 12 meses, URL
 * compartilhável, cena 3D sob demanda e proposta PDF assinável via import dinâmico.
 */
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import { dissolve, overlay } from './poster-dissolve';
import type { SignatureStrokes } from './proposal-pdf';
import {
  buildSolarQuote,
  DEFAULT_SOLAR_INPUT,
  drawSolarSketch,
  formatBrl,
  formatNum,
  ORIENTATIONS,
  type Orientation,
  parseSolarParams,
  planSolar,
  serializeSolarParams,
  solarProposalCode,
} from './solar-math';
import type { SolarScene } from './solar-scene';

const STAGES = ['Telhado livre', 'Estrutura e trilhos', 'Módulos 550 Wp', 'Insolação completa'];

export function mountSolar(section: HTMLElement): void {
  const root = section.closest('main') ?? document;
  const $ = <T extends Element>(s: string) => section.querySelector<T>(s)!;
  const $$ = <T extends Element>(s: string) => root.querySelector<T>(s);

  const form = $<HTMLFormElement>('#sl-form');
  const stage = $<HTMLElement>('#sl-stage');
  const poster = $<HTMLElement>('#sl-poster');
  const badge = $<HTMLElement>('#sl-preview-badge');
  let canvas = $<HTMLCanvasElement>('#sl-canvas');
  const loadBtn = $<HTMLButtonElement>('#sl-load');
  const tools = $<HTMLElement>('#sl-tools');
  const status = $<HTMLElement>('#sl-status');
  const sunIn = $<HTMLInputElement>('#sl-sun');
  const sunOut = $<HTMLOutputElement>('output[for="sl-sun"]');
  const stageSet = $<HTMLFieldSetElement>('#sl-stages');
  const shareBtn = $<HTMLButtonElement>('#sl-share');
  const warn = $<HTMLElement>('#sl-roof-warn');
  const tbody = $<HTMLTableSectionElement>('#sl-months-body');
  const kpis = $<HTMLElement>('#sl-kpis');
  const bill = $<HTMLInputElement>('#sl-bill');
  const tariff = $<HTMLInputElement>('#sl-tariff');
  const tilt = $<HTMLInputElement>('#sl-tilt');
  const width = $<HTMLInputElement>('#sl-width');
  const length = $<HTMLInputElement>('#sl-length');
  const region = $<HTMLSelectElement>('#sl-region');

  const qTotal = $$<HTMLElement>('#sl-quote-total');
  const qWp = $$<HTMLElement>('#sl-quote-wp');
  const qKwp = $$<HTMLElement>('#sl-quote-kwp');
  const qPay = $$<HTMLElement>('#sl-quote-payback');
  const leadForm = $$<HTMLFormElement>('#sl-lead-form');
  const pdfBtn = $$<HTMLButtonElement>('#sl-pdf-btn');
  const pdfMsg = $$<HTMLElement>('#sl-pdf-status');
  const post = $$<HTMLElement>('#sl-post-actions');
  const wa = $$<HTMLAnchorElement>('#sl-whatsapp');
  const crmBtn = $$<HTMLButtonElement>('#sl-copy-crm');
  const sig = $$<HTMLCanvasElement>('#sl-sig');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let scene: SolarScene | null = null;
  let inView = true;
  let step = 4;
  let plan = planSolar(DEFAULT_SOLAR_INPUT);
  let crmJson = '';
  let timer = 0;

  const say = (m: string, d = 0) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => (status.textContent = m), d);
  };
  const shareUrl = () => new URL(serializeSolarParams(plan.input), location.href).href;
  const setKpi = (k: string, v: string, s: string) => {
    const els = kpis.querySelectorAll<HTMLElement>(`[data-kpi="${k}"] dd`);
    if (els[0]) els[0].textContent = v;
    if (els[1]) els[1].textContent = s;
  };
  const copyText = async (txt: string, ok: string, fail: string, el: HTMLElement | null) => {
    try {
      await navigator.clipboard.writeText(txt);
      if (el) el.textContent = ok;
    } catch {
      if (el) el.textContent = fail;
    }
  };

  const render = (sync = false) => {
    const fd = new FormData(form);
    plan = planSolar({
      billBrl: Number(bill.value),
      tariffBrl: Number(tariff.value),
      orientation: (fd.get('orientacao') ?? 'norte') as Orientation,
      tiltDeg: Number(tilt.value),
      roofWidth: Number(width.value),
      roofLength: Number(length.value),
      hsp: Number(region.value),
    });
    const inp = plan.input;
    const out = (id: string, val: string, vt: string) => {
      form.querySelector(`output[for="${id}"]`)!.textContent = val;
      form.querySelector(`#${id}`)!.setAttribute('aria-valuetext', vt);
    };
    out('sl-bill', formatBrl(inp.billBrl), `${inp.billBrl} reais por mês`);
    out('sl-tilt', `${inp.tiltDeg}°`, `${inp.tiltDeg} graus`);
    out('sl-width', `${formatNum(inp.roofWidth)} m`, `${formatNum(inp.roofWidth)} metros`);
    out('sl-length', `${formatNum(inp.roofLength)} m`, `${formatNum(inp.roofLength)} metros`);

    setKpi('potencia', `${formatNum(plan.kwp, 2)} kWp`, `${plan.modules} módulos de 550 Wp (${plan.usedCols} × ${plan.usedRows})`);
    setKpi('geracao', `${plan.monthlyAvgKwh.toLocaleString('pt-BR')} kWh/mês`, `${plan.annualKwh.toLocaleString('pt-BR')} kWh/ano · cobre ${plan.coveragePct}%`);
    setKpi('inversor', `${plan.inverterKw} kW`, plan.inverterLabel);
    setKpi('economia', formatBrl(plan.annualSavingsBrl), `${formatBrl(plan.monthlySavingsBrl)}/mês · ${plan.co2KgYear} kg CO₂/ano`);
    setKpi('investimento', formatBrl(plan.investmentBrl), `Ref. ${formatBrl(plan.pricePerWp, 2)}/Wp (piloto)`);
    setKpi('payback', `${formatNum(plan.paybackYears)} anos`, `25 anos: ${formatBrl(plan.savings25yBrl)}`);

    warn.hidden = !plan.roofLimited;
    if (plan.roofLimited)
      warn.textContent = `Telhado limitado: cabem ${plan.maxModules} módulos (${plan.maxCols} × ${plan.maxRows}) dos ${plan.requiredModules} necessários (${plan.coveragePct}% do consumo).`;

    tbody.replaceChildren(
      ...plan.months.map((m) => {
        const tr = document.createElement('tr');
        const th = Object.assign(document.createElement('th'), { scope: 'row', textContent: m.label });
        const td1 = Object.assign(document.createElement('td'), { textContent: `${m.kwh.toLocaleString('pt-BR')} kWh` });
        const td2 = Object.assign(document.createElement('td'), { textContent: formatBrl(m.savingsBrl, 2) });
        tr.append(th, td1, td2);
        return tr;
      }),
    );
    if (qTotal) qTotal.textContent = formatBrl(plan.investmentBrl);
    if (qWp) qWp.textContent = `${formatBrl(plan.pricePerWp, 2)}/Wp`;
    if (qKwp) qKwp.textContent = `${formatNum(plan.kwp, 2)} kWp · ${plan.modules} mód.`;
    if (qPay) qPay.textContent = `${formatNum(plan.paybackYears)} anos`;
    badge.hidden = scene !== null || serializeSolarParams(inp) === serializeSolarParams(DEFAULT_SOLAR_INPUT);
    scene?.setPlan(plan);
    if (sync) {
      try {
        history.replaceState(null, '', serializeSolarParams(inp) + location.hash);
      } catch {
        // noop
      }
    }
  };

  // Hidratação por URL
  const u = parseSolarParams(location.search);
  bill.value = String(u.billBrl);
  tariff.value = u.tariffBrl.toFixed(2);
  tilt.value = String(u.tiltDeg);
  width.value = u.roofWidth.toFixed(1);
  length.value = u.roofLength.toFixed(1);
  const ori = form.querySelector<HTMLInputElement>(`input[name="orientacao"][value="${u.orientation}"]`);
  if (ori) ori.checked = true;
  const opt = [...region.options].find((o) => Math.abs(Number(o.value) - u.hsp) < 0.05);
  if (opt) region.value = opt.value;
  else region.add(new Option(`Personalizado (${formatNum(u.hsp)} HSP)`, u.hsp.toFixed(1), true, true));

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => {
    render(true);
    say(`${plan.modules} módulos (${formatNum(plan.kwp, 2)} kWp), payback ${formatNum(plan.paybackYears)} anos.`, 350);
  });
  shareBtn.addEventListener('click', () =>
    void copyText(shareUrl(), 'Link deste sistema copiado.', 'Copie o endereço na barra do navegador.', status),
  );

  // --- 3D ---
  const syncRun = () => scene?.setRunning(inView && !document.hidden);
  const setStage = (n: number) => {
    step = n;
    const r = stageSet.querySelector<HTMLInputElement>(`[value="${n}"]`);
    if (r) r.checked = true;
    scene?.setStage(n);
    say(`Etapa ${n} de 4: ${STAGES[n - 1]}.`);
  };
  stageSet.addEventListener('change', () => {
    const r = stageSet.querySelector<HTMLInputElement>('input:checked');
    if (r) setStage(Number(r.value));
  });
  sunIn.addEventListener('input', () => {
    const h = Number(sunIn.value);
    sunOut.textContent = `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}`;
    scene?.setSun(h);
  });

  const bind = (el: HTMLCanvasElement) => {
    el.addEventListener('keydown', (e) => {
      if (!scene || e.ctrlKey || e.metaKey || e.altKey) return;
      const v = scene.view();
      const d = Number(e.key);
      if (e.key === 'ArrowLeft') scene.setCamera({ yaw: v.yaw - 9 });
      else if (e.key === 'ArrowRight') scene.setCamera({ yaw: v.yaw + 9 });
      else if (e.key === 'ArrowUp') scene.setCamera({ pitch: v.pitch + 9 });
      else if (e.key === 'ArrowDown') scene.setCamera({ pitch: v.pitch - 9 });
      else if (e.key === '+' || e.key === '=') scene.setCamera({ distanceScale: v.distanceScale / 1.15 });
      else if (e.key === '-' || e.key === '_') scene.setCamera({ distanceScale: v.distanceScale * 1.15 });
      else if (e.key === '0') scene.setCamera({ yaw: 34, pitch: 29, distanceScale: 1 });
      else if (d >= 1 && d <= 4) setStage(d);
      else return;
      e.preventDefault();
    });
    const ptrs = new Map<number, [number, number]>();
    let pinch = 0;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      stage.dataset.dragging = '';
    });
    el.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId);
      if (!scene || !p) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      const v = scene.view();
      if (ptrs.size === 2) {
        const [[ax, ay], [bx, by]] = [...ptrs.values()] as [[number, number], [number, number]];
        const dist = Math.hypot(ax - bx, ay - by);
        if (pinch) scene.setCamera({ distanceScale: (v.distanceScale * pinch) / dist });
        pinch = dist;
      } else {
        scene.setCamera({ yaw: v.yaw - (e.clientX - p[0]) * 0.42, pitch: v.pitch + (e.clientY - p[1]) * 0.32 });
      }
    });
    const up = (e: PointerEvent) => {
      ptrs.delete(e.pointerId);
      pinch = 0;
      if (!ptrs.size) delete stage.dataset.dragging;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener(
      'wheel',
      (e) => {
        if (!scene || document.activeElement !== el) return;
        e.preventDefault();
        scene.setCamera({ distanceScale: scene.view().distanceScale * Math.exp(e.deltaY * 0.0014) });
      },
      { passive: false },
    );
  };

  let loading: Promise<void> | null = null;
  const open3d = async () => {
    if (scene) return;
    if (loading) return loading;
    return (loading = (async () => {
      loadBtn.disabled = true;
      stage.setAttribute('aria-busy', 'true');
      say('Carregando 3D…');
      let reason = '';
      try {
        reason = (await webGpuUnavailableReason()) ?? '';
        const { createSolarScene } = await import('./solar-scene');
        const make = (gl: boolean) =>
          createSolarScene(canvas, gl, { plan, hour: Number(sunIn.value), stage: step, still: () => reduced.matches });
        canvas.hidden = false;
        overlay(canvas);
        try {
          scene = await make(reason !== '');
        } catch (err) {
          if (reason) throw err;
          reason = err instanceof Error ? err.message : 'WebGPU indisponível';
          const fresh = canvas.cloneNode() as HTMLCanvasElement;
          canvas.replaceWith(fresh);
          canvas = fresh;
          scene = await make(true);
        }
      } catch (err) {
        scene = null;
        canvas.hidden = loadBtn.hidden = true;
        const why = err instanceof Error ? err.message : 'erro 3D';
        reportBackend('poster', why);
        stage.dataset.backend = 'poster';
        say(`Prévia estática: ${why}. Dimensionamento e PDF seguem ativos.`);
        return;
      } finally {
        stage.removeAttribute('aria-busy');
        loading = null;
      }
      stage.dataset.backend = scene.backend;
      badge.hidden = true;
      reportBackend(scene.backend, reason);
      bind(canvas);
      scene.resize();
      scene.setPlan(plan);
      syncRun();
      dissolve(poster, canvas, reduced.matches);
      loadBtn.hidden = true;
      tools.hidden = stageSet.hidden = false;
      say(`Cena 3D aberta em ${scene.backend}.`);
    })());
  };

  loadBtn.addEventListener('click', () => void open3d());
  $$<HTMLButtonElement>('#sl-journey-3d')?.addEventListener('click', async () => {
    section.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'start' });
    await open3d();
    setStage(4);
  });
  const cards = [...root.querySelectorAll<HTMLElement>('[data-solar-stage]')];
  if (cards.length) {
    const obs = new IntersectionObserver(
      (es) => {
        if (!scene) return;
        const top = es.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const st = top ? Number((top.target as HTMLElement).dataset.solarStage) : 0;
        if (st >= 1 && st <= 4 && st !== step) setStage(st);
      },
      { threshold: 0.55 },
    );
    cards.forEach((c) => obs.observe(c));
  }
  root.querySelectorAll<HTMLButtonElement>('[data-jump-stage]').forEach((b) =>
    b.addEventListener('click', async () => {
      section.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'start' });
      await open3d();
      if (scene) setStage(Number(b.dataset.jumpStage));
    }),
  );

  // --- Assinatura + PDF ---
  const strokes: SignatureStrokes = [];
  if (sig) {
    const ctx = sig.getContext('2d');
    let cur: Array<[number, number]> | null = null;
    const draw = () => {
      if (!ctx) return;
      const r = sig.getBoundingClientRect();
      const d = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(r.width * d));
      const h = Math.max(1, Math.round(r.height * d));
      if (sig.width !== w || sig.height !== h) {
        sig.width = w;
        sig.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = '#fdda0d';
      ctx.lineWidth = 2.2 * d;
      ctx.lineCap = ctx.lineJoin = 'round';
      for (const s of strokes) {
        if (s.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(s[0]![0] * w, s[0]![1] * h);
        for (let i = 1; i < s.length; i++) ctx.lineTo(s[i]![0] * w, s[i]![1] * h);
        ctx.stroke();
      }
    };
    const pos = (e: PointerEvent): [number, number] => {
      const r = sig.getBoundingClientRect();
      return [Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))), Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height)))];
    };
    sig.addEventListener('pointerdown', (e) => {
      sig.setPointerCapture(e.pointerId);
      strokes.push((cur = [pos(e)]));
      draw();
    });
    sig.addEventListener('pointermove', (e) => {
      if (cur) {
        cur.push(pos(e));
        draw();
      }
    });
    sig.addEventListener('pointerup', () => (cur = null));
    sig.addEventListener('pointercancel', () => (cur = null));
    $$<HTMLButtonElement>('#sl-sig-clear')?.addEventListener('click', () => {
      strokes.length = 0;
      draw();
    });
  }

  leadForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const req = [...leadForm.querySelectorAll<HTMLInputElement>('input[required]')];
    req.forEach((el) => el.toggleAttribute('aria-invalid', !el.value.trim()));
    const bad = req.find((el) => !el.value.trim());
    if (bad) {
      bad.focus();
      if (pdfMsg) pdfMsg.textContent = 'Preencha nome, cidade/UF e contato.';
      return;
    }
    const fd = new FormData(leadForm);
    const lead = {
      name: String(fd.get('name')).trim(),
      city: String(fd.get('city')).trim(),
      contact: String(fd.get('contact')).trim(),
      document: String(fd.get('document') ?? '').trim() || undefined,
    };
    const issuedAt = new Date();
    const code = solarProposalCode(plan.input, issuedAt.toISOString());
    const quote = buildSolarQuote(plan);
    const link = shareUrl();
    if (pdfBtn) pdfBtn.disabled = true;
    if (pdfMsg) pdfMsg.textContent = 'Gerando PDF…';
    try {
      const { downloadProposalPdf } = await import('./proposal-pdf');
      const { filename } = downloadProposalPdf({
        source: 'solar',
        filename: `proposta-solar-${code.toLowerCase()}.pdf`,
        code,
        title: 'PROPOSTA TECNICA — ENERGIA SOLAR',
        subtitle: 'Cafeina Dev · Construcao & Energia (Piloto)',
        issuedAt,
        validDays: 15,
        lead,
        summaryPairs: [
          ['Potencia', `${formatNum(plan.kwp, 2)} kWp`],
          ['Modulos 550 Wp', `${plan.modules} un (${plan.usedCols}x${plan.usedRows})`],
          ['Inversor', `${plan.inverterKw} kW string`],
          ['Telhado', `${formatNum(plan.input.roofWidth)}x${formatNum(plan.input.roofLength)} m`],
          ['Orientacao', `${ORIENTATIONS[plan.input.orientation].label} · ${plan.input.tiltDeg}°`],
          ['Geracao media', `${plan.monthlyAvgKwh} kWh/mes`],
          ['Economia anual', formatBrl(plan.annualSavingsBrl)],
          ['Payback', `${formatNum(plan.paybackYears)} anos`],
          ['25 anos', formatBrl(plan.savings25yBrl)],
        ],
        rows: quote.lines.map(({ item, amount, detail, unit, subtotal }) => ({ item, amount, detail, unit, subtotal })),
        totalLabel: 'INVESTIMENTO ESTIMADO',
        totalValue: formatBrl(quote.totalBrl),
        totalSubtext: `Ref.: ${formatBrl(quote.pricePerWp, 2)}/Wp · 25 anos: ${formatBrl(plan.savings25yBrl)}`,
        disclaimer:
          'Estimativa preliminar demonstrativa (ABNT NBR 16690 / NBR 5410 e ANEEL 1.000/2021). Não substitui vistoria técnica, projeto executivo nem ART/RRT.',
        shareUrl: link,
        signature: strokes.length ? strokes : undefined,
        drawSketch: (box, ops) => drawSolarSketch(plan, box, ops),
      });
      if (wa)
        wa.href = `https://wa.me/?text=${encodeURIComponent(`Proposta solar ${code}\n${lead.name} (${lead.city})\n${formatNum(plan.kwp, 2)} kWp · ${plan.modules} mód. · Payback ${formatNum(plan.paybackYears)} anos\nRef.: ${formatBrl(quote.totalBrl)}\n${link}`)}`;
      crmJson = JSON.stringify({ code, issuedAt: issuedAt.toISOString(), lead, shareUrl: link, input: plan.input, kwp: plan.kwp, modules: plan.modules, investmentBrl: plan.investmentBrl, paybackYears: plan.paybackYears, savings25yBrl: plan.savings25yBrl }, null, 2);
      if (post) post.hidden = false;
      if (pdfMsg) pdfMsg.textContent = `Proposta ${code} gerada (${filename}).`;
    } catch (err) {
      if (pdfMsg) pdfMsg.textContent = `Erro: ${err instanceof Error ? err.message : 'PDF'}.`;
    } finally {
      if (pdfBtn) pdfBtn.disabled = false;
    }
  });

  crmBtn?.addEventListener('click', () =>
    crmJson ? void copyText(crmJson, 'JSON copiado para o CRM.', 'Falha ao copiar JSON.', pdfMsg) : undefined,
  );

  $<HTMLFieldSetElement>('#sl-controls').disabled = false;
  render(false);
  shareBtn.hidden = loadBtn.hidden = false;
  const voiceBtn = form.querySelector<HTMLButtonElement>('#sl-voice');
  if (voiceBtn && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
    void import('./voice-parser').then(({ attachVoiceInput, voiceFeedback, parseVoiceSolar }) => {
      attachVoiceInput(
        voiceBtn,
        (text) => {
          const parsed = parseVoiceSolar(text);
          if (parsed.billBrl !== undefined) bill.value = String(parsed.billBrl);
          if (parsed.tiltDeg !== undefined) tilt.value = String(parsed.tiltDeg);
          if (parsed.roofWidth !== undefined) width.value = String(parsed.roofWidth);
          if (parsed.roofLength !== undefined) length.value = String(parsed.roofLength);
          if (parsed.orientation !== undefined) {
            const o = form.querySelector<HTMLInputElement>(
              `input[name="orientacao"][value="${parsed.orientation}"]`,
            );
            if (o) o.checked = true;
          }
          if (parsed.matchedSummary) {
            render(true);
            say(voiceFeedback(parsed));
          } else {
            say(`Voz: "${parsed.raw}". Não reconheci conta, orientação ou telhado.`);
          }
        },
        (msg) => say(msg),
      );
    });
  }
  new ResizeObserver(() => scene?.resize()).observe(stage);
  new IntersectionObserver(([e]) => {
    inView = e?.isIntersecting ?? true;
    syncRun();
  }).observe(stage);
  document.addEventListener('visibilitychange', syncRun);
}
