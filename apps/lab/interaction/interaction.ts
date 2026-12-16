import { observeSections } from '../route-mount';

observeSections({
  'command-palette': (s) =>
    import('../command-palette').then((m) => m.mountCommandPaletteSection(s)),
  'magnetic-dock': (s) => import('../interaction-studio').then((m) => m.mountMagneticDock(s)),
  'split-inspector': (s) => import('../interaction-studio').then((m) => m.mountSplitInspector(s)),
  'sonic-lab': (s) => import('../sonic-lab').then((m) => m.mountSonicLab(s)),
  'symptom-map': (s) => import('../symptom-map').then((m) => m.mountSymptomMap(s)),
  'rive-mark': (s) => import('../rive-mark').then((m) => m.mountRiveMark(s)),
});
