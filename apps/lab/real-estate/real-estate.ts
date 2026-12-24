import { observeSections } from '../route-mount';

observeSections({
  'real-estate-search': (s) => import('../estate-listing').then((m) => m.mountSearch(s)),
  'real-estate': (s) =>
    import('../estate-listing').then((m) => {
      m.mountListing(s);
      m.mountPlan3d(s);
    }),
  'estudo-de-luz': (s) => import('../estate-sun').then((m) => m.mountSunStudy(s)),
});
