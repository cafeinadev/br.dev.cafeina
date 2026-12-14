import { initLabVideos, observeSections } from '../route-mount';

initLabVideos();

observeSections({
  'portrait-studio': async (section) => {
    const { mountPortraitStudio } = await import('../portrait-studio');
    mountPortraitStudio(section);
  },
  'cinematography-studio': async (section) => {
    const { mountProductStudio } = await import('../product-studio');
    mountProductStudio(section);
  },
});
