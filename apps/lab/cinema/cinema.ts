import { initCommandPaletteHotkey, initLabVideos } from '../route-mount';

initCommandPaletteHotkey();
initLabVideos();

const video = document.querySelector<HTMLVideoElement>('#cinema video')!;
const action = document.querySelector<HTMLButtonElement>('#cinema button')!;
action.hidden = false;

function updateAction() {
  action.textContent = video.paused
    ? video.ended
      ? 'Rever com som'
      : video.currentTime
        ? 'Continuar com som'
        : 'Assistir com som'
    : video.muted
      ? 'Ativar som'
      : 'Pausar';
}

for (const event of ['play', 'pause', 'volumechange', 'ended', 'seeked']) {
  video.addEventListener(event, updateAction);
}
action.addEventListener('click', async () => {
  if (!video.paused && !video.muted) {
    video.pause();
    return;
  }
  video.muted = false;
  try {
    await video.play();
  } catch {
    updateAction();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) video.pause();
});
