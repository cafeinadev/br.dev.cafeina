// Micro-bootstrapper da landing: só decide quando baixar cada módulo. Sem JavaScript, o conteúdo
// e a escolha do ramo na tela do computador continuam funcionando em HTML e CSS.
const fita = document.querySelector<HTMLElement>('.fita')!;
const economia = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  ?.saveData;

/** A introdução passa uma vez por visita. Sem armazenamento, passa sempre. */
const primeiraVez = () => {
  try {
    if (sessionStorage.getItem('faisca')) return false;
    sessionStorage.setItem('faisca', '1');
  } catch {
    // Navegação privada com armazenamento bloqueado.
  }
  return true;
};

if (economia) {
  document.documentElement.classList.add('economia');
  fita.classList.add('parada', 'acesa');
} else if (matchMedia('(prefers-reduced-motion: reduce)').matches) fita.classList.add('acesa');
else {
  // Os quadros da cena só começam depois da introdução, ou no primeiro sinal de rolagem.
  let pedido = false;
  const abrir = () => {
    if (pedido) return;
    pedido = true;
    void import('./landing-cena.ts').then((modulo) => modulo.montarCena(fita));
  };
  addEventListener('scroll', abrir, { once: true, passive: true });
  const depois = () => setTimeout(abrir, 300);
  if (scrollY > 0 || location.hash || !primeiraVez()) {
    fita.classList.add('acesa');
    if (scrollY > 0) abrir();
    else {
      void import('./landing-faisca.ts').then((modulo) =>
        modulo.decifrar(document.getElementById('titulo')!, 1300),
      );
      if (document.readyState === 'complete') depois();
      else addEventListener('load', depois, { once: true });
    }
  } else
    import('./landing-faisca.ts')
      .then((modulo) => modulo.acender(fita))
      .catch(() => fita.classList.add('acesa'))
      .finally(depois);
}

let ligadas = false;
const ligar = () => {
  if (ligadas) return;
  ligadas = true;
  demos.disconnect();
  void import('./landing-demos.ts').then((modulo) => modulo.montarDemos());
};
const demos = new IntersectionObserver(
  (entradas) => {
    if (entradas.some((entrada) => entrada.isIntersecting)) ligar();
  },
  { rootMargin: '600px 0px' },
);
// Nome devolvido pelo histórico: os botões do WhatsApp precisam dele antes da rolagem.
addEventListener('pageshow', () => {
  if (document.querySelector<HTMLInputElement>('#nome')!.value) ligar();
});
for (const id of ['tela', 'laje', 'sol', 'contato']) demos.observe(document.getElementById(id)!);
