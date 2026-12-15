import { observeSections } from '../route-mount';

observeSections({
  'vfx-bench': (s) => import('../vfx-studio').then((m) => m.mountVfxBench(s)),
  'depth-parallax': (s) => import('../depth-parallax').then((m) => m.mountDepthParallax(s)),
  'vfx-particles': (s) => import('../vfx-particles').then((m) => m.mountVfxParticles(s)),
});
