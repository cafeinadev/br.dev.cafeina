import { observeSections } from '../route-mount';

observeSections({
  laje: async (section) => {
    const { mountSlab } = await import('../laje-view');
    mountSlab(section);
  },
});
