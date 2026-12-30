import type { MugStage } from '../html-canvas';
import { observeSections } from '../route-mount';

let stage: Promise<MugStage> | undefined;
const openStage = () =>
  (stage ??= import('../html-canvas').then(({ mountHtmlCanvas }) =>
    mountHtmlCanvas(document.getElementById('html-vivo')!),
  ));

let tools: Promise<void> | undefined;
const openTools = () =>
  (tools ??= Promise.all([import('../agent-tools'), openStage()]).then(([m, mug]) =>
    m.mountAgentTools(document.getElementById('agentes')!, mug),
  ));

observeSections({ 'html-vivo': openStage, agentes: openTools });
// Um agente não rola a página: com WebMCP, as ferramentas ficam prontas já na chegada.
if ('modelContext' in document) void openTools().catch(() => {});
