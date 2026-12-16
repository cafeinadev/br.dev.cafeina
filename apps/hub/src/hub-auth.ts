import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import type { User } from '@supabase/supabase-js';

const owner = { id: '3335463', login: 'thiagoprazeres' };

function isOwner(user: User | null): boolean {
  return (
    user?.identities?.some(
      (identity) => identity.provider === 'github' && identity.id === owner.id,
    ) ?? false
  );
}

export interface HubAuthConfig {
  url?: string;
  key?: string;
  callback: string;
}

export async function handleHubAuth(request: Request, { url, key, callback }: HubAuthConfig) {
  const { origin, protocol } = new URL(callback);
  const requestUrl = new URL(request.url);
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  const redirect = (location: string, status = 302) => {
    headers.set('Location', location);
    return new Response(null, { status, headers });
  };

  const cookies = new Map(
    parseCookieHeader(request.headers.get('Cookie') ?? '').map(({ name, value }) => [name, value]),
  );
  const supabase =
    url && key
      ? createServerClient(url, key, {
          auth: { detectSessionInUrl: false },
          cookieOptions: {
            httpOnly: true,
            secure: protocol === 'https:',
            sameSite: 'lax',
            path: '/',
          },
          cookies: {
            getAll: () => Array.from(cookies, ([name, value]) => ({ name, value: value ?? '' })),
            setAll(values) {
              for (const { name, value, options } of values) {
                if (options.maxAge === 0) cookies.delete(name);
                else cookies.set(name, value);
                headers.append('Set-Cookie', serializeCookieHeader(name, value, options));
              }
            },
          },
        })
      : null;

  switch (requestUrl.pathname) {
    case '/auth/github': {
      if (request.method !== 'GET') break;
      if (!supabase) return redirect('/?auth=config');
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo: callback, skipBrowserRedirect: true },
      });
      return redirect(error || !data.url ? '/?auth=failed' : data.url);
    }
    case '/auth/github/callback': {
      if (request.method !== 'GET') break;
      const codes = requestUrl.searchParams.getAll('code');
      if (!supabase || codes.length !== 1 || !codes[0]) {
        return redirect(
          requestUrl.searchParams.get('error_code') === 'hook_rejected'
            ? '/?auth=denied'
            : '/?auth=failed',
        );
      }
      const { data, error } = await supabase.auth.exchangeCodeForSession(codes[0]);
      if (error) return redirect('/?auth=failed');
      if (!isOwner(data.user)) {
        await supabase.auth.signOut({ scope: 'local' });
        return redirect('/?auth=denied');
      }
      return redirect('/');
    }
    case '/api/session': {
      if (request.method !== 'GET') break;
      const user = supabase ? (await supabase.auth.getUser()).data.user : null;
      return Response.json({ login: isOwner(user) ? owner.login : null }, { headers });
    }
    case '/auth/logout': {
      if (request.method !== 'POST') break;
      if (request.headers.get('Origin') !== origin) {
        return new Response(null, { status: 403, headers });
      }
      const { error } = supabase
        ? await supabase.auth.signOut({ scope: 'local' })
        : { error: null };
      return error ? new Response(null, { status: 502, headers }) : redirect('/', 303);
    }
    default:
      return new Response(null, { status: 404, headers });
  }

  headers.set('Allow', requestUrl.pathname === '/auth/logout' ? 'POST' : 'GET');
  return new Response(null, { status: 405, headers });
}
