import {
  assertPublicHttpUrlWeb,
  safeFetchWithRedirectsWeb,
  type PagesFunctionHandler,
} from '../types.ts';

const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const MAX_SEGMENT_BYTES = 40 * 1024 * 1024;

function rewriteManifest(manifestText: string, baseUrl: string, hintKeyUrl: string): string {
  const makeProxyUrl = (targetRaw: string): string => {
    try {
      const resolved = new URL(targetRaw, baseUrl).toString();
      const params = new URLSearchParams({ url: resolved });
      if (hintKeyUrl) {
        params.set('hint', hintKeyUrl);
      }
      return `/api/proxy?${params.toString()}`;
    } catch {
      return targetRaw;
    }
  };

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_match, uriValue: string) => {
          return `URI="${makeProxyUrl(uriValue)}"`;
        });
      }
      return makeProxyUrl(trimmed);
    })
    .join('\n');
}

export const onRequestGet: PagesFunctionHandler = async (context) => {
  const reqUrl = new URL(context.request.url);
  const targetUrl = reqUrl.searchParams.get('url')?.trim() || '';
  const hintKey = reqUrl.searchParams.get('hint')?.trim() || targetUrl;

  if (!targetUrl) {
    return Response.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  try {
    assertPublicHttpUrlWeb(targetUrl);

    let referrer: string | null = null;
    let userAgent: string | null = null;

    if (context.env.DB) {
      const hintRow = await context.env.DB
        .prepare('SELECT referrer, user_agent FROM stream_headers WHERE stream_url = ? OR stream_url = ? LIMIT 1')
        .bind(targetUrl, hintKey)
        .first<{ referrer: string | null; user_agent: string | null }>();
      if (hintRow) {
        referrer = hintRow.referrer;
        userAgent = hintRow.user_agent;
      }
    }

    const upstreamHeaders: Record<string, string> = {
      'User-Agent':
        userAgent ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: '*/*',
    };
    if (referrer) {
      upstreamHeaders.Referer = referrer;
    }

    const { response, finalUrl } = await safeFetchWithRedirectsWeb(targetUrl, upstreamHeaders);
    if (!response.ok) {
      return Response.json(
        { error: `Upstream stream returned HTTP ${response.status}` },
        { status: response.status }
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const lowerFinal = finalUrl.toLowerCase();
    const isPlaylist =
      contentType.includes('mpegurl') ||
      contentType.includes('m3u') ||
      lowerFinal.includes('.m3u8') ||
      lowerFinal.includes('.m3u');

    if (isPlaylist) {
      const len = Number(response.headers.get('content-length') || '0');
      if (len > MAX_MANIFEST_BYTES) {
        return Response.json({ error: 'Manifest exceeds maximum allowed size' }, { status: 413 });
      }
      const manifestText = await response.text();
      if (new TextEncoder().encode(manifestText).byteLength > MAX_MANIFEST_BYTES) {
        return Response.json({ error: 'Manifest exceeds maximum allowed size' }, { status: 413 });
      }

      if (manifestText.trimStart().startsWith('#EXTM3U')) {
        const rewritten = rewriteManifest(manifestText, finalUrl, hintKey || targetUrl);
        return new Response(rewritten, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }

      return new Response(manifestText, {
        status: 200,
        headers: {
          'Content-Type': contentType || 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (contentLength > MAX_SEGMENT_BYTES) {
      return Response.json({ error: 'Media segment exceeds maximum allowed size' }, { status: 413 });
    }

    return new Response(response.body, {
      status: 200,
      headers: {
        'Content-Type': contentType || 'video/mp2t',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Stream relay failed';
    return Response.json({ error: message }, { status: 502 });
  }
};
