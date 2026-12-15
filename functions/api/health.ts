import type { PagesFunctionHandler } from '../types.ts';

export const onRequestGet: PagesFunctionHandler = async (context) => {
  return Response.json({
    ok: true,
    runtime: 'cloudflare-pages',
    d1Configured: Boolean(context.env.DB),
  });
};
