import { initLabVideos, observeSections } from '../route-mount';

initLabVideos();

observeSections({
  'cinematography-studio': async (section) => {
    const { mountProductStudio } = await import('../product-studio');
    mountProductStudio(section);
  },
  'scroll-narrative': async (section) => {
    const { mountScrollNarrative } = await import('../scroll-narrative');
    mountScrollNarrative(section);
  },
});
