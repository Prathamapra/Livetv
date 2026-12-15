import { onRequestGet as handleHealth } from './api/health.ts';
import { onRequestGet as handlePlaylist } from './api/playlist.ts';
import { onRequestGet as handleProxy } from './api/proxy.ts';
import type { CloudflareEnv, ExecutionContext, PagesEventContext } from './types.ts';

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return Response.json({ error: 'Method not allowed' }, { status: 405 });
      }

      const context: PagesEventContext = {
        request,
        env,
        params: {},
        waitUntil: (promise) => ctx.waitUntil(promise),
      };

      if (url.pathname === '/api/health') {
        return handleHealth(context);
      }
      if (url.pathname === '/api/playlist') {
        return handlePlaylist(context);
      }
      if (url.pathname === '/api/proxy') {
        return handleProxy(context);
      }

      return Response.json({ error: 'API route not found' }, { status: 404 });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Static assets binding missing', { status: 500 });
  },
};
