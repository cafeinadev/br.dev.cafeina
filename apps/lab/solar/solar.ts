import { observeSections } from '../route-mount';

observeSections({
  solar: async (section) => {
    const { mountSolar } = await import('../solar-view');
    mountSolar(section);
  },
});
