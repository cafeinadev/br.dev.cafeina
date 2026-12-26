import { observeSections } from '../route-mount';

observeSections({
  'html-vivo': async (section) => {
    const { mountHtmlCanvas } = await import('../html-canvas');
    mountHtmlCanvas(section);
  },
});
