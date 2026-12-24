import { observeSections } from '../route-mount';

observeSections({
  'motion-branding': (s) => import('../motion-branding').then((m) => m.mountMotionBranding(s)),
  'rive-motion': (s) => import('../rive-motion').then((m) => m.mountRiveMotion(s)),
  'art-direction': (s) => import('../art-direction').then((m) => m.mountArtDirection(s)),
  'industrial-pilot': (s) => import('../industrial-pilot').then((m) => m.mountIndustrialPilot(s)),
});
