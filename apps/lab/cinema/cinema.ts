import { initCommandPaletteHotkey, initLabVideos } from '../route-mount';

initCommandPaletteHotkey();
const reduced = initLabVideos();

const players: HTMLVideoElement[] = [];

for (const figure of document.querySelectorAll<HTMLElement>('section.cinema figure')) {
  const video = figure.querySelector<HTMLVideoElement>('video');
  const action = figure.querySelector<HTMLButtonElement>('button');
  if (!video) continue;

  players.push(video);
  video.addEventListener('play', () => {
    for (const other of players) {
      if (other !== video && !other.paused) other.pause();
    }
  });

  // Filme sem som não tem botão: ficam só os controles do navegador.
  if (!action) continue;
  action.hidden = false;

  const syncCaptions = () => {
    const track = video.textTracks[0];
    if (!track) return;
    if (!video.paused && video.muted) {
      track.mode = 'showing';
    } else if (!video.muted && track.mode === 'showing') {
      track.mode = 'hidden';
    }
  };

  const updateAction = () => {
    action.removeAttribute('aria-busy');
    action.textContent = video.paused
      ? video.ended
        ? 'Rever com som'
        : video.currentTime
          ? 'Continuar com som'
          : 'Assistir com som'
      : video.muted
        ? 'Ativar som'
        : 'Pausar';
    syncCaptions();
  };

  for (const ev of ['pointerenter', 'focusin', 'touchstart'] as const) {
    action.addEventListener(
      ev,
      () => {
        if (!reduced.matches && video.preload === 'none') video.preload = 'metadata';
      },
      { once: true, passive: true },
    );
  }

  for (const event of ['play', 'playing', 'pause', 'volumechange', 'ended', 'seeked']) {
    video.addEventListener(event, updateAction);
  }

  action.addEventListener('click', async () => {
    if (!video.paused && !video.muted) {
      video.pause();
      return;
    }
    video.muted = false;
    if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      action.setAttribute('aria-busy', 'true');
      action.textContent = 'Carregando…';
    }
    try {
      await video.play();
    } catch {
      updateAction();
    }
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    for (const video of players) video.pause();
  }
});
