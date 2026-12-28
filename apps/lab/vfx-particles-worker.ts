import { runWorker } from './canvas-renderer';
import { createParticleEngine } from './vfx-particles-gpu';
import { startParticles } from './vfx-particles-loop';

runWorker(async (canvas, report) => startParticles(await createParticleEngine(canvas), report));
