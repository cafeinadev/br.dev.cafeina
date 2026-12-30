// Pages em modo avançado. O build inclui este módulo no inventário, fora do JS do navegador.
import {
  createMarkdownResponse,
  markdownForPath,
  wantsMarkdown,
} from '../lab/worker/agent-negotiate.ts';
import {
  personalizeHtml,
  pickVariant,
  resolveCampaignCopy,
  shouldPersonalize,
  withAcceptVary,
} from '../lab/worker/edge-personalize.ts';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request & { cf?: { city?: string; region?: string } }, env: Env) {
    const url = new URL(request.url);
    if (url.pathname !== '/' || !['GET', 'HEAD'].includes(request.method)) {
      return env.ASSETS.fetch(request);
    }
    if (wantsMarkdown(request))
      return createMarkdownResponse(markdownForPath('/')!, request.method);
    const response = withAcceptVary(await env.ASSETS.fetch(request));
    if (!shouldPersonalize(url) || response.status !== 200) return response;

    const variant = pickVariant(request);
    const copy = resolveCampaignCopy(url, request.cf?.city || request.cf?.region);
    const result = personalizeHtml(response, copy, variant);
    if (result !== response) {
      result.headers.append(
        'Set-Cookie',
        `cd_var=${variant}; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax`,
      );
    }
    return result;
  },
};
