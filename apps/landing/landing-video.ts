// Vídeos mudos em loop por cima das fotos, com um botão de pausa por seção. Só tocam com a foto na
// tela e a aba aberta. Se o arquivo não vem ou o navegador recusa, a foto continua no lugar.
export function montarVideos(secao: HTMLElement, lista: [Element, string][]) {
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'pausa';
  botao.hidden = true;
  let pausado = false;
  const visiveis = new Set<Element>();
  const nome = lista.length > 1 ? 'vídeos' : 'vídeo';

  const videos = lista.map(([caixa, endereco]) => {
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'none';
    video.setAttribute('aria-hidden', 'true');
    video.addEventListener('playing', () => {
      video.classList.add('on');
      botao.hidden = false;
    });
    video.addEventListener('error', () => {
      video.classList.remove('on');
      botao.hidden = !videos.some((outro) => outro.classList.contains('on'));
    });
    video.src = endereco;
    caixa.append(video);
    return video;
  });

  const decidir = () => {
    for (const video of videos)
      if (visiveis.has(video.parentElement!) && !pausado && !document.hidden)
        void video.play().catch(() => {});
      else video.pause();
    botao.textContent = `${pausado ? 'Tocar' : 'Pausar'} ${nome}`;
  };
  botao.addEventListener('click', () => {
    pausado = !pausado;
    decidir();
  });
  document.addEventListener('visibilitychange', decidir);
  const io = new IntersectionObserver((entradas) => {
    for (const { target, isIntersecting } of entradas)
      if (isIntersecting) visiveis.add(target);
      else visiveis.delete(target);
    decidir();
  });
  for (const [caixa] of lista) io.observe(caixa);
  secao.append(botao);
}
