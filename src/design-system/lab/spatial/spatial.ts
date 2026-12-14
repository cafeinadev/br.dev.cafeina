import { observeSections } from '../route-mount';

observeSections({
  'spatial-design': async (section) => {
    const { mountSpatial } = await import('../spatial-studio');
    mountSpatial(section);
  },
});
