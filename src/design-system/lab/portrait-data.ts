import baselineSrc from './media/portraits/baseline.webp';
import blackAndWhiteSrc from './media/portraits/black-and-white.webp';
import cinematicSrc from './media/portraits/cinematic.webp';
import corporateSrc from './media/portraits/corporate.webp';
import creativeDeveloperSrc from './media/portraits/creative-developer.webp';
import editorialSrc from './media/portraits/editorial.webp';
import environmentalSrc from './media/portraits/environmental.webp';
import experimental3dSrc from './media/portraits/experimental-3d.webp';
import lifestyleSrc from './media/portraits/lifestyle.webp';

export type LightingGroup = 'studio-soft' | 'rim-warm' | 'natural' | 'monochrome' | 'stylized';
export type LensOption = '35mm' | '50mm' | '85mm';
export type FramingOption = 'close-up' | 'meio-busto' | 'plano-medio';

export interface PaletteSwatch {
  id: string;
  name: string;
  hex: string;
  role: 'recommended' | 'avoid';
}

export interface FidelityCriterion {
  id:
    | 'geometry'
    | 'skin'
    | 'hairBeardGlasses'
    | 'proportions'
    | 'lighting'
    | 'expression'
    | 'consistency'
    | 'naturalness';
  label: string;
  detail: string;
}

export interface PortraitStyle {
  id: string;
  name: string;
  application: string;
  src: string;
  alt: string;
  lighting: string;
  lightingGroup: LightingGroup;
  lens: LensOption;
  aperture: string;
  framing: FramingOption;
  framingLabel: string;
  aspectRatio: '4:5';
  paletteColors: string[];
  wardrobe: string;
  model: string;
  prompt: string;
  parameters: string;
  fidelityScores: Record<FidelityCriterion['id'], number>;
  fidelityNote: string;
}

export interface ModelComparisonEntry {
  id: string;
  label: string;
  pipeline: string;
  src: string;
  alt: string;
  specs: string;
  summary: string;
  scores: Record<FidelityCriterion['id'], number>;
}

export const baselinePortrait = {
  id: 'baseline',
  name: 'Referência Base · Luz Neutra',
  src: baselineSrc,
  alt: 'Retrato base de Thiago Prazeres com camiseta verde-oliva sobre fundo neutro para análise de coloração pessoal',
};

export const autumnPalette: PaletteSwatch[] = [
  { id: 'deep-olive', name: 'Deep Olive', hex: '#3E4B26', role: 'recommended' },
  { id: 'forest-green', name: 'Forest Green', hex: '#1B4D2B', role: 'recommended' },
  { id: 'warm-navy', name: 'Warm Navy', hex: '#1B2E52', role: 'recommended' },
  { id: 'teal', name: 'Teal', hex: '#0F565E', role: 'recommended' },
  { id: 'camel', name: 'Camel', hex: '#B38A53', role: 'recommended' },
  { id: 'rust', name: 'Rust / Terracotta', hex: '#9C491F', role: 'recommended' },
  { id: 'chocolate', name: 'Chocolate Brown', hex: '#4B3120', role: 'recommended' },
  { id: 'burgundy', name: 'Burgundy', hex: '#6D1924', role: 'recommended' },
  { id: 'icy-blue', name: 'Icy Pastel Blue', hex: '#B9D3EE', role: 'avoid' },
  { id: 'stark-white', name: 'Stark White', hex: '#F8F9FA', role: 'avoid' },
  { id: 'cool-lavender', name: 'Cool Lavender', hex: '#C5B4E3', role: 'avoid' },
  { id: 'light-gray', name: 'Light Cool Gray', hex: '#C7CCD1', role: 'avoid' },
];

export const fidelityCriteria: FidelityCriterion[] = [
  {
    id: 'geometry',
    label: 'Geometria facial',
    detail: 'Distância interpupilar, ponte nasal, arco das sobrancelhas e contorno do maxilar.',
  },
  {
    id: 'skin',
    label: 'Textura natural da pele',
    detail: 'Poros, sardas sutis e variações reais preservadas sem suavização plástica.',
  },
  {
    id: 'hairBeardGlasses',
    label: 'Barba, cabelo e óculos',
    detail:
      'Sem óculos neste set de referência; fios grisalhos na barba e topete ondulado preservados.',
  },
  {
    id: 'proportions',
    label: 'Proporções anatômicas',
    detail: 'Escala coerente entre cabeça, pescoço, ombros e linha do colarinho.',
  },
  {
    id: 'lighting',
    label: 'Iluminação plausível',
    detail: 'Direção única de luz principal, queda de sombra e recorte consistentes com a lente.',
  },
  {
    id: 'expression',
    label: 'Naturalidade das expressões',
    detail: 'Olhar direto, tensão muscular relaxada e sorriso contido sem rigidez.',
  },
  {
    id: 'consistency',
    label: 'Consistência entre retratos',
    detail: 'Reconhecimento imediato da mesma pessoa ao alternar entre as 8 direções.',
  },
  {
    id: 'naturalness',
    label: 'Ausência de aspecto artificial',
    detail: 'Sem halos de HDR, nitidez sintética ou texturas repetitivas.',
  },
];

export const lightingLabels: Record<LightingGroup, string> = {
  'studio-soft': 'Estúdio suave (Rembrandt)',
  'rim-warm': 'Recorte âmbar / quente',
  natural: 'Luz natural direcional',
  monochrome: 'Monocromático alto contraste',
  stylized: 'Volumétrica espacial 3D',
};

export const framingLabels: Record<FramingOption, string> = {
  'close-up': 'Close-up',
  'meio-busto': 'Meio-busto',
  'plano-medio': 'Plano médio',
};

export const portraitStyles: PortraitStyle[] = [
  {
    id: 'corporate',
    name: 'Corporate Portrait',
    application: 'LinkedIn e apresentações profissionais',
    src: corporateSrc,
    alt: 'Retrato corporativo de Thiago Prazeres em blazer Warm Navy sobre malha Deep Olive, iluminação suave de estúdio',
    lighting: 'Rembrandt suave com preenchimento quente sutil',
    lightingGroup: 'studio-soft',
    lens: '85mm',
    aperture: 'f/2.0',
    framing: 'meio-busto',
    framingLabel: 'Meio-busto',
    aspectRatio: '4:5',
    paletteColors: ['warm-navy', 'deep-olive'],
    wardrobe: 'Blazer Warm Navy (#1B2E52) sobre malha Deep Olive (#3E4B26)',
    model: 'Nano Banana · Passagem DS 2.1 (3:4 → 4:5)',
    prompt:
      'Corporate studio portrait of Thiago Prazeres wearing a tailored matte Warm Navy (#1B2E52) unstructured blazer over a Deep Olive (#3E4B26) fine-knit crewneck. 85mm f/2.0, soft sculpted Rembrandt studio key light, dark warm-graphite backdrop, natural skin pores, silver-streaked wavy hair and beard, no glasses.',
    parameters: 'aspect_ratio=3:4→4:5 · lens=85mm · aperture=f/2.0 · palette=Outono Profundo',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 5,
      naturalness: 5,
    },
    fidelityNote: 'Alta precisão facial e textura de tecido realista sem suavização de pele.',
  },
  {
    id: 'creative-developer',
    name: 'Creative Developer',
    application: 'Landing da Cafeína Dev',
    src: creativeDeveloperSrc,
    alt: 'Retrato de Thiago Prazeres com sobrecamisa Deep Olive e recorte de luz âmbar sobre fundo grafite escuro',
    lighting: 'Key light suave + recorte âmbar (#fdda0d) à esquerda',
    lightingGroup: 'rim-warm',
    lens: '50mm',
    aperture: 'f/1.8',
    framing: 'meio-busto',
    framingLabel: 'Meio-busto',
    aspectRatio: '4:5',
    paletteColors: ['deep-olive', 'chocolate'],
    wardrobe: 'Sobrecamisa Deep Olive (#3E4B26) aberta sobre camiseta grafite',
    model: 'Nano Banana · Passagem DS 2.1 (3:4 → 4:5)',
    prompt:
      'Editorial developer portrait of Thiago Prazeres in a matte Deep Olive (#3E4B26) cotton overshirt over charcoal tee. 50mm f/1.8, deep matte graphite studio (#191b16) with directional warm amber / Energy Yellow (#fdda0d) rim light on left hair and shoulder, authentic skin texture, no glasses.',
    parameters: 'aspect_ratio=3:4→4:5 · lens=50mm · aperture=f/1.8 · rim=#fdda0d',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 5,
      naturalness: 5,
    },
    fidelityNote: 'Alinhado diretamente ao fundo #191b16 e ao destaque amarelo da marca.',
  },
  {
    id: 'cinematic',
    name: 'Cinematic Portrait',
    application: 'Hero de alto impacto',
    src: cinematicSrc,
    alt: 'Retrato cinematográfico de Thiago Prazeres com polo grafite e luz de recorte dourada intensa',
    lighting: 'Recorte dourado intenso em estúdio escuro',
    lightingGroup: 'rim-warm',
    lens: '85mm',
    aperture: 'f/1.8',
    framing: 'close-up',
    framingLabel: 'Close-up',
    aspectRatio: '4:5',
    paletteColors: ['chocolate', 'camel'],
    wardrobe: 'Polo grafite texturizada com contraste quente de contorno',
    model: 'Referência Cinematográfica Prévia (4:5)',
    prompt:
      'Cinematic dark-studio portrait of Thiago Prazeres wearing a charcoal knit polo shirt. Strong golden-amber rim light illuminating curly hair and jawline against matte black backdrop, 85mm f/1.8 compression, natural pores and freckles.',
    parameters: 'aspect_ratio=4:5 · lens=85mm · aperture=f/1.8 · ref=inputs/Thiago',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 4,
      consistency: 5,
      naturalness: 5,
    },
    fidelityNote: 'Referência base de iluminação dramática usada para calibrar a série 2.1.',
  },
  {
    id: 'editorial',
    name: 'Editorial',
    application: 'Instagram e publicações',
    src: editorialSrc,
    alt: 'Retrato editorial de Thiago Prazeres com sobrecamisa Rust/Terracotta e sombras diagonais de janela',
    lighting: 'Luz natural de janela com sombras diagonais',
    lightingGroup: 'natural',
    lens: '85mm',
    aperture: 'f/2.2',
    framing: 'meio-busto',
    framingLabel: 'Meio-busto',
    aspectRatio: '4:5',
    paletteColors: ['rust', 'chocolate'],
    wardrobe: 'Sobrecamisa Rust / Terracotta (#9C491F) sobre camiseta Chocolate (#4B3120)',
    model: 'Nano Banana · Passagem DS 2.1 (3:4 → 4:5)',
    prompt:
      'Editorial portrait of Thiago Prazeres in a textured Rust/Terracotta (#9C491F) linen-cotton overshirt over Chocolate Brown (#4B3120) tee. 85mm f/2.2, late-afternoon natural window sunlight casting diagonal architectural shadows on warm dark plaster wall, authentic skin pores, no glasses.',
    parameters: 'aspect_ratio=3:4→4:5 · lens=85mm · aperture=f/2.2 · palette=Rust+Chocolate',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 5,
      naturalness: 5,
    },
    fidelityNote:
      'Temperatura terrosa da paleta Outono Profundo valorizada pela luz de fim de tarde.',
  },
  {
    id: 'environmental',
    name: 'Environmental Portrait',
    application: 'Ambiente real de trabalho',
    src: environmentalSrc,
    alt: 'Retrato documental de Thiago Prazeres com suéter Forest Green sentado à mesa de trabalho com monitor e luminária quente',
    lighting: 'Luz ambiente de estúdio + luminária de mesa quente',
    lightingGroup: 'natural',
    lens: '35mm',
    aperture: 'f/2.0',
    framing: 'plano-medio',
    framingLabel: 'Plano médio',
    aspectRatio: '4:5',
    paletteColors: ['forest-green', 'warm-navy'],
    wardrobe: 'Suéter de tricô fino Forest Green (#1B4D2B)',
    model: 'Nano Banana · Passagem DS 2.1 (3:4 → 4:5)',
    prompt:
      'Documentary environmental portrait of Thiago Prazeres in a Forest Green (#1B4D2B) knit sweater seated at a dark wood and slate software studio desk. 35mm f/2.0 wide context with out-of-focus dark monitor, warm tungsten desk lamp, natural posture and hands, no screen text or logos.',
    parameters: 'aspect_ratio=3:4→4:5 · lens=35mm · aperture=f/2.0 · context=studio-desk',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 4,
      naturalness: 5,
    },
    fidelityNote:
      'Lente de 35 mm integra o ambiente real mantendo anatomia natural das mãos e postura.',
  },
  {
    id: 'black-and-white',
    name: 'Black & White',
    application: 'Identidade autoral',
    src: blackAndWhiteSrc,
    alt: 'Retrato em preto e branco de alto contraste de Thiago Prazeres destacando textura de pele e fios grisalhos',
    lighting: 'Luz lateral esculpida em P&B (haleto de prata)',
    lightingGroup: 'monochrome',
    lens: '50mm',
    aperture: 'f/2.0',
    framing: 'close-up',
    framingLabel: 'Close-up',
    aspectRatio: '4:5',
    paletteColors: ['chocolate'],
    wardrobe: 'Malha escura texturizada de alto contraste tonal',
    model: 'Nano Banana · Passagem DS 2.1 (3:4 → 4:5)',
    prompt:
      'Pure silver-gelatin monochrome black-and-white portrait of Thiago Prazeres wearing a dark matte knit crewneck. 50mm f/2.0 close-up, sculpted side key light, subtle hair rim separation, crisp skin pores and silver beard micro-texture, no sepia tint.',
    parameters: 'aspect_ratio=3:4→4:5 · lens=50mm · aperture=f/2.0 · tone=monochrome',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 5,
      naturalness: 5,
    },
    fidelityNote: 'Microcontraste tonal preserva poros e fios grisalhos sem aspecto artificial.',
  },
  {
    id: 'lifestyle',
    name: 'Lifestyle',
    application: 'Comunicação mais humana',
    src: lifestyleSrc,
    alt: 'Retrato natural e descontraído de Thiago Prazeres com sorriso sutil e iluminação lateral quente',
    lighting: 'Luz suave de ambiente com recorte quente sutil',
    lightingGroup: 'rim-warm',
    lens: '50mm',
    aperture: 'f/1.8',
    framing: 'meio-busto',
    framingLabel: 'Meio-busto',
    aspectRatio: '4:5',
    paletteColors: ['deep-olive', 'camel'],
    wardrobe: 'Camisa aberta grafite sobre camiseta escura e fundo verde-oliva',
    model: 'Retrato Natural da Landing (Adaptado 1:1 → 4:5)',
    prompt:
      'Candid approachable portrait of Thiago Prazeres (existing landing reference adapted to 4:5), warm natural directional side glow on hair, relaxed slight smile, deep olive-charcoal neutral backdrop.',
    parameters: 'aspect_ratio=1:1→4:5 · lens=50mm · source=landing-portrait',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 5,
      naturalness: 5,
    },
    fidelityNote:
      'Retrato real já publicado na landing, padronizado em 4:5 para consistência da série.',
  },
  {
    id: 'experimental-3d',
    name: 'Experimental 3D',
    application: 'Creative Lab',
    src: experimental3dSrc,
    alt: 'Retrato experimental de Thiago Prazeres com planos geométricos translúcidos em vidro fumê e recorte amarelo',
    lighting: 'Recorte volumétrico #fdda0d + planos espaciais fumê',
    lightingGroup: 'stylized',
    lens: '50mm',
    aperture: 'f/2.0',
    framing: 'meio-busto',
    framingLabel: 'Meio-busto',
    aspectRatio: '4:5',
    paletteColors: ['deep-olive', 'teal'],
    wardrobe: 'Gola estruturada grafite com planos translúcidos ao fundo',
    model: 'Nano Banana · Passagem Espacial DS 2.1 (3:4 → 4:5)',
    prompt:
      'Experimental spatial-design portrait of Thiago Prazeres in matte dark graphite studio (#191b16), Energy Yellow (#fdda0d) rim light and floating translucent smoked-glass geometric planes in depth, preserving exact facial geometry and skin micro-detail.',
    parameters: 'aspect_ratio=3:4→4:5 · lens=50mm · layer=spatial-glass · rim=#fdda0d',
    fidelityScores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 4,
      expression: 4,
      consistency: 5,
      naturalness: 4,
    },
    fidelityNote:
      'Preserva geometria facial exata com planos espaciais translúcidos alinhados ao Spatial Design.',
  },
];

export const modelComparisons: ModelComparisonEntry[] = [
  {
    id: 'baseline-neutral',
    label: 'Referência Base · Luz Neutra',
    pipeline: 'Foto base de análise cromática (Outono Profundo)',
    src: baselineSrc,
    alt: 'Retrato base de Thiago Prazeres em luz neutra sobre fundo claro',
    specs: 'Luz frontal difusa · Camiseta Deep Olive · Sem pós-processamento',
    summary:
      'Referência neutra usada como âncora no comparador para auditar desvios de proporção e tom de pele.',
    scores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 3,
      expression: 4,
      consistency: 5,
      naturalness: 5,
    },
  },
  {
    id: 'nano-banana-creative',
    label: 'Nano Banana · Direção Outono Profundo',
    pipeline: 'Passagem generativa guiada (50 mm · DS 2.1)',
    src: creativeDeveloperSrc,
    alt: 'Retrato Creative Developer gerado com Nano Banana mantendo geometria facial e recorte âmbar',
    specs: '50 mm f/1.8 · Deep Olive + recorte #fdda0d · 800×1000 WebP',
    summary:
      'Equilibra fidelidade anatômica completa com direção de arte da marca e figurino Outono Profundo.',
    scores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 5,
      naturalness: 5,
    },
  },
  {
    id: 'nano-banana-corporate',
    label: 'Nano Banana · Estúdio 85 mm',
    pipeline: 'Passagem generativa corporativa (85 mm · DS 2.1)',
    src: corporateSrc,
    alt: 'Retrato corporativo 85 mm em blazer Warm Navy e malha Deep Olive',
    specs: '85 mm f/2.0 · Luz Rembrandt suave · Warm Navy + Deep Olive',
    summary:
      'Compressão óptica de 85 mm reduz distorção facial e eleva a textura natural de pele e tecidos.',
    scores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 5,
      consistency: 5,
      naturalness: 5,
    },
  },
  {
    id: 'cinematic-reference',
    label: 'Estúdio Cinematográfico · Prévia',
    pipeline: 'Render de referência cinematográfica (85 mm)',
    src: cinematicSrc,
    alt: 'Retrato cinematográfico de referência com luz dourada lateral',
    specs: '85 mm f/1.8 · Recorte dourado lateral · Polo grafite',
    summary:
      'Referência prévia de alto impacto utilizada como âncora visual de cabelo, barba e luz lateral.',
    scores: {
      geometry: 5,
      skin: 5,
      hairBeardGlasses: 5,
      proportions: 5,
      lighting: 5,
      expression: 4,
      consistency: 5,
      naturalness: 5,
    },
  },
];
