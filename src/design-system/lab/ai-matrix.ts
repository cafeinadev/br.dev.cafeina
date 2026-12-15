export type DirectionId = 'outono' | 'ambar' | 'industrial';
export type ModelId = 'imagegen' | 'nano-banana-pro' | 'veo-3-1';

interface Shot {
  id: string;
  label: string;
  prompt: string;
  lensMm: number;
  aperture: string;
}

interface Direction {
  label: string;
  subject: string;
  environment: string;
  shots: Shot[];
  lighting: { key: string; fill: string; accent: string; colorTempK: number };
  palette: Array<{ name: string; hex: string }>;
  negative: string[];
  checklist: string[];
  cameraMove: string;
  audio: string;
}

export const DIRECTIONS: Record<DirectionId, Direction> = {
  outono: {
    label: 'Personal Branding · Outono Profundo',
    subject:
      'Thiago Prazeres wearing a matte Deep Olive cotton overshirt over a charcoal tee, silver-streaked wavy hair and beard, no glasses',
    environment: 'deep matte graphite studio backdrop (#191b16)',
    shots: [
      {
        id: 'meio-busto',
        label: 'Meio-busto · 85 mm',
        prompt: 'Head-and-shoulders portrait',
        lensMm: 85,
        aperture: 'f/2.0',
      },
      {
        id: 'close-up',
        label: 'Close-up · 85 mm',
        prompt: 'Tight close-up portrait',
        lensMm: 85,
        aperture: 'f/2.8',
      },
      {
        id: 'plano-medio',
        label: 'Plano médio · 50 mm',
        prompt: 'Waist-up editorial portrait',
        lensMm: 50,
        aperture: 'f/1.8',
      },
    ],
    lighting: {
      key: 'soft sculpted Rembrandt key light, camera left',
      fill: 'subtle warm bounce fill, 2 stops under key',
      accent: 'Energy Yellow (#fdda0d) rim light on hair and shoulder',
      colorTempK: 4300,
    },
    palette: [
      { name: 'Deep Olive', hex: '#3E4B26' },
      { name: 'Warm Navy', hex: '#1B2E52' },
      { name: 'Camel', hex: '#B38A53' },
      { name: 'Rust / Terracotta', hex: '#9C491F' },
      { name: 'Chocolate Brown', hex: '#4B3120' },
    ],
    negative: [
      'altered facial geometry or interpupillary distance',
      'smoothed, waxy or airbrushed skin',
      'added glasses, jewelry or tattoos',
      'icy pastel blue, cool lavender or stark white wardrobe',
      'symmetrical beauty-filter face',
      'extra fingers or deformed hands',
      'text, logos or watermarks',
    ],
    checklist: [
      'Geometria facial idêntica à referência base',
      'Textura natural da pele, com poros e sem suavização',
      'Barba e cabelo grisalhos preservados, sem óculos',
      'Proporções de cabeça, pescoço e ombros coerentes',
      'Uma única direção de luz principal com recorte âmbar',
      'Expressão relaxada, olhar direto',
      'Figurino dentro da paleta Outono Profundo',
      'Nenhum aspecto artificial visível a 2,5×',
    ],
    cameraMove: 'slow 8% dolly-in at eye level',
    audio: 'quiet studio room tone, no music',
  },
  ambar: {
    label: 'Produto Âmbar · Luz de estúdio',
    subject:
      'a cylindrical amber smoked-glass table lamp with a frosted warm inner diffuser, brushed steel base and thin steel handle',
    environment: 'dark textured plaster wall and a cracked dark stone tabletop',
    shots: [
      {
        id: 'hero',
        label: 'Hero 3/4 · 100 mm',
        prompt: 'Three-quarter hero product shot',
        lensMm: 100,
        aperture: 'f/5.6',
      },
      {
        id: 'macro',
        label: 'Detalhe macro · 100 mm',
        prompt: 'Macro detail of the glass and steel junction',
        lensMm: 100,
        aperture: 'f/8',
      },
      {
        id: 'ambiente',
        label: 'Ambiente · 50 mm',
        prompt: 'Wide atmospheric still life',
        lensMm: 50,
        aperture: 'f/4',
      },
    ],
    lighting: {
      key: 'practical light from the lamp diffuser, 2700 K',
      fill: 'low warm grazing light raking across the wall texture',
      accent: 'thin specular highlight along the glass edge and steel base',
      colorTempK: 2700,
    },
    palette: [
      { name: 'Âmbar vidro', hex: '#B8691C' },
      { name: 'Energy Yellow', hex: '#fdda0d' },
      { name: 'Grafite', hex: '#191b16' },
      { name: 'Aço escovado', hex: '#8A8D84' },
    ],
    negative: [
      'fingerprints, dust or smudges on the glass',
      'double or impossible reflections',
      'warped handle or asymmetric glass body',
      'plastic-looking glass without refraction',
      'clipped highlights inside the diffuser',
      'cool white or blue light spill',
      'text, logos or watermarks',
    ],
    checklist: [
      'Geometria do produto fiel ao objeto real',
      'Vidro com transparência e refração coerentes',
      'Reflexo especular plausível no aço escovado',
      'Temperatura de cor quente e consistente (2700 K)',
      'Difusor sem estouro de altas luzes',
      'Sombra de contato presente sob a base',
      'Textura da parede e da pedra legível',
      'Nenhum artefato de geração visível a 2,5×',
    ],
    cameraMove: 'slow 12° orbit around the lamp at table height',
    audio: 'faint room ambience and a soft electrical hum',
  },
  industrial: {
    label: 'Industrial · Bravo/Mega',
    subject:
      'a yellow 5 kVA portable generator with black tubular chassis and wheels, or an ISO 20 ft office container module in yellow with dark structure',
    environment: 'active construction site in Pernambuco, Brazil, compacted soil and overcast sky',
    shots: [
      {
        id: 'aberto',
        label: 'Plano aberto · 24 mm',
        prompt: 'Wide establishing shot',
        lensMm: 24,
        aperture: 'f/8',
      },
      {
        id: 'detalhe',
        label: 'Detalhe técnico · 50 mm',
        prompt: 'Technical detail of the control panel and chassis',
        lensMm: 50,
        aperture: 'f/5.6',
      },
      {
        id: 'operacao',
        label: 'Operação · 35 mm',
        prompt: 'Documentary shot of an operator using full PPE next to the equipment',
        lensMm: 35,
        aperture: 'f/8',
      },
    ],
    lighting: {
      key: 'overcast daylight, soft and directional from the sky',
      fill: 'natural ground bounce',
      accent: 'safety-yellow surfaces kept below clipping',
      colorTempK: 5600,
    },
    palette: [
      { name: 'Amarelo segurança', hex: '#fdda0d' },
      { name: 'Grafite técnico', hex: '#111209' },
      { name: 'Aço Corten', hex: '#8B4A2B' },
    ],
    negative: [
      'invented brand names, fake certifications or readable fake text',
      'impossible mechanical parts or missing wheels',
      'operators without helmet, gloves or safety boots',
      'unsafe operation or exposed live wiring',
      'tilted horizon or floating equipment',
      'oversaturated cartoon yellow',
      'watermarks',
    ],
    checklist: [
      'Proporções reais do equipamento (ISO 20 pés ou 5 kVA)',
      'Detalhes mecânicos plausíveis e completos',
      'EPI completo em qualquer pessoa em cena',
      'Marca preservada, sem texto inventado',
      'Horizonte nivelado e equipamento apoiado no solo',
      'Luz do dia coerente com o céu',
      'Escala humana correta',
      'Nenhum artefato de geração visível a 2,5×',
    ],
    cameraMove: 'slow lateral tracking shot along the equipment',
    audio: 'distant construction ambience and wind',
  },
};

export const MODELS: Record<ModelId, { label: string; kind: 'image' | 'video'; note: string }> = {
  imagegen: {
    label: 'ImageGen',
    kind: 'image',
    note: 'Single descriptive paragraph, photographic language first.',
  },
  'nano-banana-pro': {
    label: 'Nano Banana Pro',
    kind: 'image',
    note: 'Use the attached reference image as the identity and geometry anchor; change only what this prompt describes.',
  },
  'veo-3-1': {
    label: 'Veo 3.1',
    kind: 'video',
    note: 'Single continuous 8-second shot, no cuts.',
  },
};

const VIDEO_RATIOS = ['16:9', '9:16'];

export interface MatrixInput {
  direction: DirectionId;
  model: ModelId;
  ratio: string;
  shot: string;
  subject: string;
}

export function buildMatrix(input: MatrixInput) {
  const d = DIRECTIONS[input.direction];
  const m = MODELS[input.model];
  const shot = d.shots.find((s) => s.id === input.shot) ?? d.shots[0];
  const subject = input.subject.trim() || d.subject;
  const ratio = m.kind === 'video' && !VIDEO_RATIOS.includes(input.ratio) ? '16:9' : input.ratio;
  const paletteText = d.palette.map((p) => `${p.name} (${p.hex})`).join(', ');

  const spec = {
    schema: 'cafeina.art-direction/v1',
    direction: d.label,
    model: m.label,
    output: m.kind,
    aspect_ratio: ratio,
    camera: {
      shot: shot.prompt,
      lens_mm: shot.lensMm,
      aperture: shot.aperture,
      sensor: 'full frame',
    },
    lighting: {
      key: d.lighting.key,
      fill: d.lighting.fill,
      accent: d.lighting.accent,
      color_temp_k: d.lighting.colorTempK,
    },
    palette: d.palette,
    subject,
    environment: d.environment,
    ...(m.kind === 'video'
      ? { motion: { duration_s: 8, camera_move: d.cameraMove, cuts: 0 }, audio: d.audio }
      : {}),
    negative: d.negative,
  };

  const prompt = [
    `${shot.prompt} of ${subject}.`,
    `Shot on a full-frame camera, ${shot.lensMm}mm at ${shot.aperture}, aspect ratio ${ratio}.`,
    `Lighting: ${d.lighting.key}; ${d.lighting.fill}; ${d.lighting.accent}; ${d.lighting.colorTempK} K.`,
    `Palette: ${paletteText}.`,
    `Environment: ${d.environment}.`,
    m.kind === 'video'
      ? `Motion: ${d.cameraMove}, 8 seconds. Audio: ${d.audio}.`
      : 'Photographic realism, natural micro-texture, no retouching look.',
    m.note,
  ].join('\n');

  return {
    json: JSON.stringify(spec, null, 2),
    prompt,
    negative: d.negative.map((n) => `- ${n}`).join('\n'),
    checklist: d.checklist,
    ratio,
    coerced: ratio !== input.ratio,
  };
}

export function mountMatrixBuilder(section: HTMLElement): void {
  const form = section.querySelector<HTMLFormElement>('#ai-matrix-form');
  const shotSelect = section.querySelector<HTMLSelectElement>('#ai-shot');
  const ratioSelect = section.querySelector<HTMLSelectElement>('#ai-ratio');
  const subjectInput = section.querySelector<HTMLTextAreaElement>('#ai-subject');
  const out = {
    json: section.querySelector<HTMLElement>('#ai-out-json'),
    prompt: section.querySelector<HTMLElement>('#ai-out-prompt'),
    negative: section.querySelector<HTMLElement>('#ai-out-negative'),
  };
  const checklist = section.querySelector<HTMLUListElement>('#ai-checklist');
  const score = section.querySelector<HTMLOutputElement>('#ai-score');
  const status = section.querySelector<HTMLElement>('#ai-matrix-status');
  if (!form || !shotSelect || !checklist) return;

  const value = (name: string) =>
    (form.elements.namedItem(name) as RadioNodeList | HTMLSelectElement | null)?.value ?? '';

  const fillShots = (direction: DirectionId) => {
    shotSelect.replaceChildren(
      ...DIRECTIONS[direction].shots.map((s) => new Option(s.label, s.id)),
    );
    if (subjectInput) subjectInput.placeholder = DIRECTIONS[direction].subject;
  };

  const updateScore = () => {
    const boxes = checklist.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    const done = Array.from(boxes).filter((b) => b.checked).length;
    if (score) score.value = `${done} de ${boxes.length} critérios aprovados`;
  };

  const render = () => {
    const result = buildMatrix({
      direction: value('direction') as DirectionId,
      model: value('model') as ModelId,
      ratio: ratioSelect?.value ?? '4:5',
      shot: shotSelect.value,
      subject: subjectInput?.value ?? '',
    });
    if (out.json) out.json.textContent = result.json;
    if (out.prompt) out.prompt.textContent = result.prompt;
    if (out.negative) out.negative.textContent = result.negative;
    checklist.replaceChildren(
      ...result.checklist.map((text, i) => {
        const li = document.createElement('li');
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.name = `fidelity-${i}`;
        label.append(box, ` ${text}`);
        li.append(label);
        return li;
      }),
    );
    updateScore();
    return result;
  };

  form.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.closest('#ai-checklist')) {
      updateScore();
      return;
    }
    if (target.name === 'direction') fillShots(target.value as DirectionId);
    const result = render();
    if (status) {
      status.textContent = result.coerced
        ? `O Veo 3.1 gera apenas 16:9 ou 9:16; usei ${result.ratio}.`
        : `Matriz atualizada: ${DIRECTIONS[value('direction') as DirectionId].label} · ${
            MODELS[value('model') as ModelId].label
          } · ${result.ratio}.`;
    }
  });
  subjectInput?.addEventListener('input', () => {
    render();
  });
  form.addEventListener('submit', (event) => event.preventDefault());

  for (const button of section.querySelectorAll<HTMLButtonElement>('[data-ai-copy]')) {
    button.hidden = false;
    button.addEventListener('click', async () => {
      const target = section.querySelector<HTMLElement>(`#${button.dataset.aiCopy}`);
      if (!target) return;
      const text = target.textContent ?? '';
      try {
        await navigator.clipboard.writeText(text);
        if (status) status.textContent = `${button.dataset.aiLabel ?? 'Bloco'} copiado.`;
      } catch {
        getSelection()?.selectAllChildren(target);
        if (status) status.textContent = 'Texto selecionado. Use Ctrl+C ou ⌘C para copiar.';
      }
    });
  }

  fillShots(value('direction') as DirectionId);
  render();
}
