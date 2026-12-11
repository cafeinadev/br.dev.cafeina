import { Router } from 'express';
import { handleHubAuth } from './hub-auth';

export function githubAuth(defaultCallback = 'http://127.0.0.1:4200/auth/github/callback') {
  const router = Router();
  const config = {
    url: process.env['SUPABASE_URL'],
    key: process.env['SUPABASE_PUBLISHABLE_KEY'],
    callback: process.env['HUB_AUTH_CALLBACK_URL'] ?? defaultCallback,
  };

  router.all(
    ['/auth/github', '/auth/github/callback', '/auth/logout', '/api/session'],
    async (req, res) => {
      const headers = new Headers();
      for (const name of ['Cookie', 'Origin']) {
        const value = req.get(name);
        if (value) headers.set(name, value);
      }
      const request = new Request(new URL(req.originalUrl, config.callback), {
        method: req.method === 'HEAD' ? 'GET' : req.method,
        headers,
      });
      const response = await handleHubAuth(request, config);
      for (const [name, value] of response.headers) {
        if (name !== 'set-cookie') res.set(name, value);
      }
      for (const cookie of response.headers.getSetCookie()) res.append('Set-Cookie', cookie);
      res.status(response.status).send(Buffer.from(await response.arrayBuffer()));
    },
  );

  return router;
}
