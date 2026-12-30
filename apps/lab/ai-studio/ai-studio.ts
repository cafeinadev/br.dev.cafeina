import { observeSections } from '../route-mount';

observeSections({
  'prompt-matrix': (s) => import('../ai-matrix').then((m) => m.mountMatrixBuilder(s)),
  'model-inspector': (s) => import('../ai-inspector').then((m) => m.mountInspector(s)),
  'local-depth': (s) => import('../local-depth').then((m) => m.mountLocalDepth(s)),
  'teste-no-ambiente': (s) => import('../depth-compose').then((m) => m.mountDepthCompose(s)),
});
