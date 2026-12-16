import { observeSections } from '../route-mount';

observeSections({
  'prompt-matrix': (s) => import('../ai-matrix').then((m) => m.mountMatrixBuilder(s)),
  'model-inspector': (s) => import('../ai-inspector').then((m) => m.mountInspector(s)),
});
