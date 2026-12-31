// Micro-bootstrapper da landing: só decide quando baixar cada módulo. Sem JavaScript, o conteúdo
// e a escolha do ramo na tela do computador continuam funcionando em HTML e CSS.
const fita = document.querySelector<HTMLElement>('.fita')!;
const economia = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  ?.saveData;

if (economia) fita.classList.add('parada');
else if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  // Os quadros da cena só começam depois da primeira tela pronta, ou no primeiro sinal de rolagem.
  let pedido = false;
  const abrir = () => {
    if (pedido) return;
    pedido = true;
    void import('./landing-cena.ts').then((modulo) => modulo.montarCena(fita));
  };
  if (scrollY > 0) abrir();
  addEventListener('scroll', abrir, { once: true, passive: true });
  const depois = () => setTimeout(abrir, 600);
  if (document.readyState === 'complete') depois();
  else addEventListener('load', depois, { once: true });
}

const demos = new IntersectionObserver(
  (entradas) => {
    if (!entradas.some((entrada) => entrada.isIntersecting)) return;
    demos.disconnect();
    void import('./landing-demos.ts').then((modulo) => modulo.montarDemos());
  },
  { rootMargin: '600px 0px' },
);
for (const id of ['tela', 'laje', 'sol', 'contato']) demos.observe(document.getElementById(id)!);
