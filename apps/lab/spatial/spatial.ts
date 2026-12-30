import { observeSections } from '../route-mount';

observeSections({
  'spatial-design': (s) => import('../spatial-studio').then((m) => m.mountSpatial(s)),
  'product-3d': (s) => import('../product-3d').then((m) => m.mountProduct3d(s)),
  'product-ar': (s) => import('../ar-view').then((m) => m.mountAr(s)),
  'gaussian-splat': (s) => import('../splat-view').then((m) => m.mountSplat(s)),
  'before-after': (s) => import('../before-after').then((m) => m.mountBeforeAfter(s)),
  'studio-3d': (s) => import('../studio-3d').then((m) => m.mountStudio3d(s)),
});
