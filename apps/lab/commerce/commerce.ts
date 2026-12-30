import { observeSections } from '../route-mount';

observeSections({
  'scope-configurator': (s) =>
    import('../commerce-studio').then((m) => m.mountScopeConfigurator(s)),
  'roi-simulator': (s) => import('../commerce-studio').then((m) => m.mountRoiSimulator(s)),
  'case-theater': (s) => import('../commerce-studio').then((m) => m.mountCaseTheater(s)),
  plantao: (s) => import('../live-alert').then((m) => m.mountLiveAlertPanel(s)),
});
