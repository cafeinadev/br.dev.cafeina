// Gera o catálogo fictício da busca de /lab/real-estate/ (#170): filtros por rádio, mapa de PE
// por região e cards com padrão único de dados.
// Uso: node creative/real-estate/ficha/catalogo.mjs > /tmp/catalogo.html
// Os imóveis são fictícios. Os municípios e bairros são reais só para situar cada região.
export const REGIOES = [
  ['rmr', 'Recife e litoral norte'],
  ['litoral-sul', 'Litoral sul'],
  ['agreste', 'Agreste'],
  ['sertao', 'Sertão'],
];
export const TIPOS = [
  ['apartamento', 'Apartamento'],
  ['casa', 'Casa'],
  ['terreno', 'Terreno'],
  ['comercial', 'Comercial'],
];
// [código, tipo, finalidade, região, local, quartos, banheiros, área m², preço (R$ ou R$/mês)]
export const IMOVEIS = [
  ['DEMO-01', 'apartamento', 'comprar', 'litoral-sul', 'Muro Alto, Ipojuca', 3, 2, 79, 690000],
  ['DEMO-02', 'apartamento', 'comprar', 'rmr', 'Boa Viagem, Recife', 3, 2, 98, 820000],
  ['DEMO-03', 'apartamento', 'alugar', 'rmr', 'Casa Forte, Recife', 2, 2, 68, 3200],
  ['DEMO-04', 'casa', 'comprar', 'rmr', 'Bairro Novo, Olinda', 4, 3, 180, 950000],
  ['DEMO-05', 'comercial', 'alugar', 'rmr', 'Bairro do Recife, Recife', 0, 1, 45, 2900],
  ['DEMO-06', 'apartamento', 'alugar', 'litoral-sul', 'Porto de Galinhas, Ipojuca', 1, 1, 38, 2400],
  ['DEMO-07', 'casa', 'comprar', 'litoral-sul', 'Centro, Tamandaré', 3, 2, 140, 780000],
  ['DEMO-08', 'casa', 'comprar', 'agreste', 'Condomínio em Gravatá', 4, 4, 260, 1350000],
  ['DEMO-09', 'apartamento', 'alugar', 'agreste', 'Maurício de Nassau, Caruaru', 2, 1, 62, 1800],
  ['DEMO-10', 'terreno', 'comprar', 'agreste', 'Heliópolis, Garanhuns', 0, 0, 450, 210000],
  ['DEMO-11', 'apartamento', 'comprar', 'sertao', 'Centro, Petrolina', 3, 2, 92, 480000],
  ['DEMO-12', 'casa', 'alugar', 'sertao', 'Nossa Senhora da Penha, Serra Talhada', 3, 2, 150, 2100],
];

const brl = (v) => v.toLocaleString('pt-BR');
const nome = (lista, id) => lista.find(([i]) => i === id)[1];

function card([cod, tipo, fin, reg, local, q, b, area, preco]) {
  const fatos = [
    q ? `${q} ${q === 1 ? 'quarto' : 'quartos'}` : null,
    b ? `${b} ${b === 1 ? 'banheiro' : 'banheiros'}` : null,
    `${brl(area)} m²`,
  ].filter(Boolean);
  const valor = fin === 'alugar' ? `R$ ${brl(preco)}<small>/mês</small>` : `R$ ${brl(preco)}`;
  const titulo = `${nome(TIPOS, tipo)} ${fin === 'alugar' ? 'para alugar' : 'à venda'}`;
  const link =
    cod === 'DEMO-01'
      ? `<a href="#real-estate">Ver a ficha <span class="sr-only">do Residencial Maré Mansa</span></a>`
      : '';
  return `<li class="estate-card" data-type="${tipo}" data-deal="${fin}" data-region="${reg}" data-beds="${q}">
  <p class="estate-card__tag">${nome(REGIOES, reg)} · ${cod}</p>
  <h3>${titulo}</h3>
  <p>${local}</p>
  <p class="estate-card__price">${valor}</p>
  <ul class="estate-card__facts" role="list">${fatos.map((f) => `<li>${f}</li>`).join('')}</ul>${link}
</li>`;
}

const radios = (name, legend, opcoes) => `<fieldset>
  <legend>${legend}</legend>
  ${opcoes
    .map(
      ([v, l], i) =>
        `<label><input type="radio" name="${name}" id="${name}-${v}" value="${v}"${i === 0 ? ' checked' : ''} /> ${l}${name === 'regiao' && v !== 'todas' ? ` <span data-count="${v}">(${IMOVEIS.filter((m) => m[3] === v).length})</span>` : ''}</label>`,
    )
    .join('\n  ')}
</fieldset>`;

const out = [
  `<form class="search__filters" aria-label="Filtros do catálogo">`,
  radios('finalidade', 'Finalidade', [
    ['todas', 'Todas'],
    ['comprar', 'Comprar'],
    ['alugar', 'Alugar'],
  ]),
  radios('regiao', 'Região', [['todas', 'Todo o estado'], ...REGIOES]),
  radios('tipo', 'Tipo', [['todos', 'Todos'], ...TIPOS]),
  radios('quartos', 'Quartos', [
    ['0', 'Qualquer'],
    ['2', '2 ou mais'],
    ['3', '3 ou mais'],
    ['4', '4 ou mais'],
  ]),
  `</form>`,
  `<div class="search__results">`,
  `<ul class="search__list" role="list">`,
  ...IMOVEIS.map(card),
  `</ul>`,
  `<p class="search__count" aria-hidden="true"></p>`,
  `</div>`,
];
console.log(out.join('\n'));
