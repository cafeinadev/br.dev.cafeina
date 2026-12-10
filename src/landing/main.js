import './landing.css';
import { initHeroMotion } from '../shared/brand-motion.js';

const channels = [
  {
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/in/thbezerra/',
    description: 'Contato profissional com Thiago Prazeres.',
    ariaLabel: 'Conectar com Thiago Prazeres no LinkedIn',
    cta: 'Conectar →',
  },
  {
    label: 'Instagram',
    href: 'https://www.instagram.com/cafeina_dev/',
    description: 'Publicações e bastidores da Cafeína Dev.',
    ariaLabel: 'Abrir Instagram da Cafeína Dev',
    cta: 'Seguir →',
  },
  {
    label: 'GitHub',
    href: 'https://github.com/cafeinadesign',
    description: 'Repositórios públicos da Cafeína.',
    ariaLabel: 'Abrir organização Cafeína no GitHub',
    cta: 'Explorar →',
  },
  {
    label: 'DEV Community',
    href: 'https://dev.to/cafeinadesign',
    description: 'Artigos da Cafeína Design.',
    ariaLabel: 'Abrir perfil da Cafeína Design no DEV Community',
    cta: 'Ler →',
  },
  {
    label: 'Medium',
    href: 'https://thiagoprazeres.medium.com/',
    description: 'Textos de Thiago Prazeres.',
    ariaLabel: 'Abrir Medium de Thiago Prazeres',
    cta: 'Ler →',
  },
  {
    label: 'YouTube',
    href: 'https://www.youtube.com/@cafeina_dev',
    description: 'Vídeos da Cafeína Dev.',
    ariaLabel: 'Abrir YouTube da Cafeína Dev',
    cta: 'Assistir →',
  },
];

function renderChannels() {
  const grid = document.querySelector('[data-channels]');
  if (!grid) return;
  grid.innerHTML = channels
    .map(
      (channel) => `
      <a
        class="channel card"
        href="${channel.href}"
        target="_blank"
        rel="noopener noreferrer"
      >
        <strong>${channel.label}</strong>
        <p>${channel.description}</p>
        <span class="channel__cta" aria-hidden="true">${channel.cta}</span>
      </a>`,
    )
    .join('');
}

function renderFooterLinks() {
  const list = document.querySelector('[data-footer-links]');
  if (!list) return;
  const channelLinks = channels
    .map(
      (channel) => `
      <li>
        <a href="${channel.href}" aria-label="${channel.ariaLabel}" target="_blank" rel="noopener noreferrer">
          ${channel.label}
        </a>
      </li>`,
    )
    .join('');
  list.innerHTML = `${channelLinks}<li><a href="https://design-system.cafeina.dev.br/">Design system</a></li>`;
}

renderChannels();
renderFooterLinks();
initHeroMotion(document.querySelector('[data-hero-visual]'));
