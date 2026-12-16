import { observeSections } from '../route-mount';

observeSections({
  'creative-automation': async (section) => {
    const { mountAutomationStudio } = await import('../automation-studio');
    mountAutomationStudio(section);
  },
});
