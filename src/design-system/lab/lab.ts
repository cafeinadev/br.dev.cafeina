import { initLabVideos, observeSections } from './route-mount';

const reducedMotion = initLabVideos();
const film = document.querySelector<HTMLVideoElement>('#film');
const frame = document.querySelector<HTMLSelectElement>('#film-frame');
const loop = document.querySelector<HTMLInputElement>('#film-loop');

if (film && frame && loop) {
  const updateFilm = () => {
    film.dataset.frame = frame.value;
    film.loop = loop.checked && !reducedMotion.matches;
  };
  frame.addEventListener('change', updateFilm);
  loop.addEventListener('change', updateFilm);
  const updateLoopPolicy = () => {
    loop.disabled = reducedMotion.matches;
    if (loop.disabled) loop.checked = false;
    updateFilm();
  };
  reducedMotion.addEventListener('change', updateLoopPolicy);
  updateLoopPolicy();
}

observeSections({
  movimento: async (section) => {
    const { mountMotion } = await import('./motion-lab');
    mountMotion(section);
  },
  'scroll-experiences': async (section) => {
    const { mountScrollExperience } = await import('./scroll-experience');
    mountScrollExperience(section);
  },
  'css-nativo': async (section) => {
    const { mountNativeCss } = await import('./native-css');
    mountNativeCss(section);
  },
  'creative-coding': async (section) => {
    const { mountParticles } = await import('./graphics');
    mountParticles(section);
  },
});
