import { observeSections } from '../route-mount';

observeSections({
  'motion-branding': async (section) => {
    const { mountMotionBranding } = await import('../motion-branding');
    mountMotionBranding(section);
  },
  'art-direction': async (section) => {
    const { mountArtDirection } = await import('../art-direction');
    mountArtDirection(section);
  },
  'industrial-pilot': async (section) => {
    const { mountIndustrialPilot } = await import('../industrial-pilot');
    mountIndustrialPilot(section);
  },
});
