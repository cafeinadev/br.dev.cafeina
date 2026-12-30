/**
 * Estúdios e geometria do menu do Lab. O menu (lab-menu.ts) e o gerador do .riv
 * (scripts/rive/menu.mjs) leem este arquivo, então os links em HTML caem em cima dos hexágonos.
 */
export interface Studio {
  slug: string;
  name: string;
  /** Idioma do nome, quando não é português. */
  lang?: 'en';
  about: string;
}

export const GROUPS: readonly { name: string; studios: readonly Studio[] }[] = [
  {
    name: 'Para negócios',
    studios: [
      {
        slug: 'real-estate',
        name: 'Real Estate',
        lang: 'en',
        about: 'Busca com mapa, plantas, maquete 3D e a luz do sol em cada andar.',
      },
      {
        slug: 'commerce',
        name: 'Commerce',
        lang: 'en',
        about: 'Escopo e cotação, simulador de ROI e cases.',
      },
      {
        slug: 'showcase',
        name: 'Showcase',
        lang: 'en',
        about: 'Showreel e galeria de projetos.',
      },
      {
        slug: 'automation',
        name: 'Automation',
        lang: 'en',
        about: 'Peças criativas montadas por código.',
      },
      {
        slug: 'laje',
        name: 'Laje',
        about: 'Laje pré-moldada em 3D, com medidas e lista de materiais.',
      },
      {
        slug: 'solar',
        name: 'Solar 3D',
        about: 'Telhado fotovoltaico 3D, insolação real e proposta PDF.',
      },
    ],
  },
  {
    name: 'Imagem e filme',
    studios: [
      {
        slug: 'imaging',
        name: 'Imaging',
        lang: 'en',
        about: 'Retratos, fotografia e ambientes com IA.',
      },
      {
        slug: 'ai-studio',
        name: 'AI Studio',
        lang: 'en',
        about: 'Matriz de prompts e inspetor com lupa.',
      },
      {
        slug: 'film',
        name: 'Film',
        lang: 'en',
        about: 'Luz de estúdio e uma narrativa que anda com a rolagem.',
      },
      { slug: 'cinema', name: 'Cinema', about: 'Filmes autorais da Cafeína Dev.' },
    ],
  },
  {
    name: '3D e código',
    studios: [
      {
        slug: 'spatial',
        name: 'Spatial 3D',
        lang: 'en',
        about: 'Produto, estúdio navegável e café líquido em 3D.',
      },
      {
        slug: 'vfx',
        name: 'VFX',
        lang: 'en',
        about: 'Shaders, luz em fotos e campos que reagem ao ponteiro.',
      },
      { slug: 'native', name: 'CSS nativo', about: 'O que o navegador já faz sem biblioteca.' },
      { slug: 'css', name: 'CSS experimental', about: 'Recursos novos do CSS em teste.' },
    ],
  },
  {
    name: 'Marca e interação',
    studios: [
      {
        slug: 'branding',
        name: 'Branding',
        lang: 'en',
        about: 'A marca em movimento, em SVG e Rive.',
      },
      {
        slug: 'typography',
        name: 'Typography',
        lang: 'en',
        about: 'Tratamentos tipográficos que você edita.',
      },
      {
        slug: 'interaction',
        name: 'Interaction',
        lang: 'en',
        about: 'Símbolo interativo, busca rápida e som.',
      },
      {
        slug: 'html-vivo',
        name: 'HTML vivo',
        about: 'Uma página de verdade na tela de um computador 3D.',
      },
    ],
  },
];

export const STUDIOS: readonly Studio[] = GROUPS.flatMap((group) => group.studios);

export interface Layout {
  width: number;
  height: number;
  /** Do centro à ponta de cada hexágono. */
  radius: number;
  /** Centro de cada hexágono, na ordem de STUDIOS. */
  cells: readonly (readonly [number, number])[];
}

/** Colmeia com pontas para cima: linhas alternadas andam meio hexágono para o lado. */
function honeycomb(
  rows: readonly number[],
  { pitch, gap, left, shift }: { pitch: number; gap: number; left: number; shift: number },
  width: number,
): Layout {
  const radius = (pitch - gap) / Math.sqrt(3);
  const rowPitch = (pitch * Math.sqrt(3)) / 2;
  const margin = radius * 0.16; // folga para o hexágono em destaque crescer
  const cells = rows.flatMap((count, row) =>
    Array.from({ length: count }, (_, column): [number, number] => [
      left + pitch * (column + 0.5) + (row % 2) * shift,
      margin + radius + row * rowPitch,
    ]),
  );
  return {
    width,
    height: Math.ceil((margin + radius) * 2 + (rows.length - 1) * rowPitch),
    radius,
    cells,
  };
}

/** Tela larga: uma linha por grupo, com o nome do grupo à esquerda. */
const wide = honeycomb(
  GROUPS.map((group) => group.studios.length),
  { pitch: 145, gap: 8, left: 152, shift: 72.5 },
  880,
);

/** Celular: linhas de três e dois, na mesma ordem. */
const tallRows: number[] = [];
for (let left = STUDIOS.length; left > 0; left -= tallRows[tallRows.length - 1]) {
  tallRows.push(Math.min(left, tallRows.length % 2 ? 2 : 3));
}
const tall = honeycomb(tallRows, { pitch: 116, gap: 6, left: 6, shift: 58 }, 360);

/** Sobra do desenho em volta da colmeia, para a luz se apagar antes da borda. */
export const BLEED = 130;

export const LAYOUTS = { wide, tall } as const;
export type LayoutName = keyof typeof LAYOUTS;
