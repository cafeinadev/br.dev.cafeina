import { observeSections } from '../route-mount';

observeSections({
  'kinetic-typography': async (section) => {
    const { mountKineticTypography } = await import('../kinetic-typography');
    mountKineticTypography(section);
  },
});
