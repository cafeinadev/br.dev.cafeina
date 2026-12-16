export const themes = { energia: 'Amarelo Energia', grafite: 'Grafite', papel: 'Papel' };
export const layouts = { poster: 'Pôster', texto: 'Texto', arte: 'Arte' };
export const fonts = { friends: 'Friends UltraBold', barlow: 'Barlow Condensed' };

export interface Card {
  label: string;
  title: string;
  body: string;
  theme: keyof typeof themes;
  layout: keyof typeof layouts;
  font: keyof typeof fonts;
  alt: string;
}

export interface Publication {
  title: string;
  research: string;
  sources: string;
  caption: string;
  order: string[];
}

export interface Edition {
  slug: string;
  publication: Publication;
  cards: Record<string, Card>;
}

export const validId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function checkText(value: unknown, field: string, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new Error(`Preencha “${field}” com até ${limit} caracteres.`);
  }
}

export function validateCard(card: Card) {
  checkText(card.label, 'Etapa', 32);
  checkText(card.title, 'Título', 80);
  checkText(card.body, 'Texto', 220);
  checkText(card.alt, 'Descrição da arte', 350);
  if (
    !Object.hasOwn(themes, card.theme) ||
    !Object.hasOwn(layouts, card.layout) ||
    !Object.hasOwn(fonts, card.font)
  ) {
    throw new Error('Confira a composição, a tipografia e a cor do card.');
  }
}

export function validatePublication(publication: Publication) {
  checkText(publication.title, 'Nome do carrossel', 80);
  checkText(publication.research, 'Pesquisa', 8000);
  checkText(publication.sources, 'Fontes', 4000);
  checkText(publication.caption, 'Legenda', 4000);
  const ids = publication.order;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.some((id) => typeof id !== 'string' || !validId.test(id)) ||
    new Set(ids).size !== ids.length
  ) {
    throw new Error('Use identificadores únicos para os cards em “order”.');
  }
}
