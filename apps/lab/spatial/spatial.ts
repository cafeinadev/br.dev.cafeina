import { observeSections } from '../route-mount';

observeSections({
  'spatial-design': async (section) => {
    const { mountSpatial } = await import('../spatial-studio');
    mountSpatial(section);
  },
  'product-3d': async (section) => {
    const { mountProduct3d } = await import('../product-3d');
    mountProduct3d(section);
  },
  'product-ar': async (section) => {
    const { mountAr } = await import('../ar-view');
    await mountAr(section);
  },
  'before-after': async (section) => {
    const { mountBeforeAfter } = await import('../before-after');
    mountBeforeAfter(section);
  },
  'studio-3d': async (section) => {
    const { mountStudio3d } = await import('../studio-3d');
    mountStudio3d(section);
  },
});
