import { observeSections } from '../route-mount';

observeSections({
  'css-nativo': async (section) => {
    const { mountNativeCss } = await import('../native-css');
    mountNativeCss(section);
  },
});
