import { handleHubAuth } from '../src/hub-auth';

interface HubPagesContext {
  request: Request;
  env: {
    SUPABASE_URL?: string;
    SUPABASE_PUBLISHABLE_KEY?: string;
    HUB_PAGES_ORIGIN?: string;
  };
}

const productionOrigin = 'https://hub.cafeina.dev.br';

export function onRequest({ request, env }: HubPagesContext) {
  const { origin } = new URL(request.url);
  if (origin !== productionOrigin && origin !== env.HUB_PAGES_ORIGIN) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  return handleHubAuth(request, {
    url: env.SUPABASE_URL,
    key: env.SUPABASE_PUBLISHABLE_KEY,
    callback: new URL('/auth/github/callback', origin).href,
  });
}
