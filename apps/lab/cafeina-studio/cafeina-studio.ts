import { observeSections } from '../route-mount';

observeSections({
  estudio: async (section) => {
    const { mountCafeinaStudio } = await import('../cafeina-studio-view');
    mountCafeinaStudio(section);
  },
});
