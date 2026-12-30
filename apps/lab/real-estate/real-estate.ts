import { observeSections } from '../route-mount';

observeSections({
  'real-estate-search': (s) => import('../estate-listing').then((m) => m.mountSearch(s)),
  'real-estate': (s) =>
    import('../estate-listing').then((m) => {
      m.mountListing(s);
      m.mountPlan3d(s);
    }),
  'plan-ar': async (s) => {
    const [{ mountAr }, { readRooms }] = await Promise.all([
      import('../ar-view'),
      import('../estate-listing'),
    ]);
    const page = document.getElementById('real-estate')!;
    await mountAr(s, (plan) => readRooms(page, plan));
  },
  'estudo-de-luz': (s) => import('../estate-sun').then((m) => m.mountSunStudy(s)),
});
