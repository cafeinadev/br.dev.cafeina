import { observeSections } from '../route-mount';

observeSections({
  'vfx-bench': (s) => import('../vfx-studio').then((m) => m.mountVfxBench(s)),
  'depth-parallax': (s) => import('../depth-parallax').then((m) => m.mountDepthParallax(s)),
  'vfx-particles': (s) => import('../vfx-particles').then((m) => m.mountVfxParticles(s)),
  'fluid-sim': (s) => import('../vfx-fluid').then((m) => m.mountVfxFluid(s)),
  'sdf-field': (s) => import('../sdf-field').then((m) => m.mountSdfDemo(s)),
  'sdf-studio': (s) => import('../sdf-studio').then((m) => m.mountSdfStudio(s)),
  'ray-cafe': (s) => import('../ray-cafe').then((m) => m.mountRayCafe(s)),
});
