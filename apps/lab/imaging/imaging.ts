import { initLabVideos, observeSections } from '../route-mount';

initLabVideos();

observeSections({
  'real-estate-studio': async (section) => {
    const { mountEstate } = await import('../real-estate');
    mountEstate(section);
  },
  'portrait-studio': async (section) => {
    const { mountPortraitStudio } = await import('../portrait-studio');
    mountPortraitStudio(section);
  },
});
