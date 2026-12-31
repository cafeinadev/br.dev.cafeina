// Pages em modo avançado. O build inclui este módulo no inventário, fora do JS do navegador.
import {
  createMarkdownResponse,
  markdownForPath,
  wantsMarkdown,
} from '../lab/worker/agent-negotiate.ts';
import { withAcceptVary } from '../lab/worker/edge-personalize.ts';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname !== '/' || !['GET', 'HEAD'].includes(request.method)) {
      return env.ASSETS.fetch(request);
    }
    if (wantsMarkdown(request))
      return createMarkdownResponse(markdownForPath('/')!, request.method);
    return withAcceptVary(await env.ASSETS.fetch(request));
  },
};
