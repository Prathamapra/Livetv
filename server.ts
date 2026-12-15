import express from 'express';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { createServer as createViteServer } from 'vite';
import {
  parseLanguageIndexM3U,
  parseM3U,
  type LanguageLookup,
  type ParsedM3U,
} from './src/lib/m3uParser.ts';

const gzipAsync = promisify(gzip);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_PLAYLIST_URL = 'https://iptv-org.github.io/iptv/index.m3u';
const LANGUAGE_INDEX_URL = 'https://iptv-org.github.io/iptv/index.language.m3u';
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_PLAYLIST_BYTES = 15 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const MAX_SEGMENT_BYTES = 40 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;

interface CachedPlaylist {
  data: ParsedM3U;
  expiresAt: number;
}

interface CachedLanguageLookup {
  lookup: LanguageLookup;
  expiresAt: number;
}

interface StreamHeaderHint {
  referrer?: string;
  userAgent?: string;
}

const playlistCache = new Map<string, CachedPlaylist>();
const streamHeaderHints = new Map<string, StreamHeaderHint>();
let cachedLanguageLookup: CachedLanguageLookup | null = null;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) {
    return isPrivateOrReservedIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) {
        return isPrivateOrReservedIpv4(mapped);
      }
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // unique local
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (normalized.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are permitted');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not permitted');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local or internal hostnames are not permitted');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Private or loopback IP addresses are not permitted');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve target host');
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Target host resolves to a restricted network address');
    }
  }

  return parsed;
}

async function safeFetchWithRedirects(
  rawUrl: string,
  headers: Record<string, string>,
  maxRedirects = 5
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validatedUrl = await assertPublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(validatedUrl.toString(), {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) {
          throw new Error('Redirect response missing Location header');
        }
        currentUrl = new URL(location, validatedUrl).toString();
        continue;
      }

      return { response, finalUrl: validatedUrl.toString() };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many upstream redirects');
}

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

  const lines = manifestText.split(/\r?\n/);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." attributes in tags like #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA
        return line.replace(/URI="([^"]+)"/gi, (_match, uriValue: string) => {
          return `URI="${makeProxyUrl(uriValue)}"`;
        });
      }

      return makeProxyUrl(trimmed);
    })
    .join('\n');
}

async function loadLanguageLookup(forceRefresh: boolean): Promise<LanguageLookup | undefined> {
  if (!forceRefresh && cachedLanguageLookup && cachedLanguageLookup.expiresAt > Date.now()) {
    return cachedLanguageLookup.lookup;
  }

  try {
    const { response } = await safeFetchWithRedirects(LANGUAGE_INDEX_URL, {
      'User-Agent': 'MeridianLive/1.0',
      Accept: 'audio/x-mpegurl, application/x-mpegurl, text/plain, */*',
    });
    if (!response.ok) return cachedLanguageLookup?.lookup;

    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_PLAYLIST_BYTES) {
      return cachedLanguageLookup?.lookup;
    }

    const lookup = parseLanguageIndexM3U(text);
    cachedLanguageLookup = {
      lookup,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    return lookup;
  } catch {
    return cachedLanguageLookup?.lookup;
  }
}

async function loadPlaylist(sourceUrl: string, forceRefresh: boolean): Promise<ParsedM3U> {
  const cached = playlistCache.get(sourceUrl);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const isIptvOrgFeed = sourceUrl.startsWith('https://iptv-org.github.io/iptv/');
  const [playlistFetch, languageLookup] = await Promise.all([
    safeFetchWithRedirects(sourceUrl, {
      'User-Agent': 'MeridianLive/1.0',
      Accept: 'audio/x-mpegurl, application/x-mpegurl, text/plain, */*',
    }),
    isIptvOrgFeed ? loadLanguageLookup(forceRefresh) : Promise.resolve(undefined),
  ]);

  const { response } = playlistFetch;

  if (!response.ok) {
    throw new Error(`Upstream playlist returned HTTP ${response.status}`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader && Number(contentLengthHeader) > MAX_PLAYLIST_BYTES) {
    throw new Error('Playlist exceeds maximum allowed size');
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_PLAYLIST_BYTES) {
    throw new Error('Playlist exceeds maximum allowed size');
  }

  const parsed = parseM3U(text, sourceUrl, languageLookup);

  for (const ch of parsed.channels) {
    if (ch.referrer || ch.userAgent) {
      streamHeaderHints.set(ch.url, {
        referrer: ch.referrer,
        userAgent: ch.userAgent,
      });
    }
  }

  if (playlistCache.size >= 5) {
    const oldestKey = playlistCache.keys().next().value;
    if (oldestKey) playlistCache.delete(oldestKey);
  }

  playlistCache.set(sourceUrl, {
    data: parsed,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return parsed;
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/playlist', async (req, res) => {
    const requestedUrl = typeof req.query.url === 'string' && req.query.url.trim()
      ? req.query.url.trim()
      : DEFAULT_PLAYLIST_URL;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    try {
      await assertPublicHttpUrl(requestedUrl);
      const parsed = await loadPlaylist(requestedUrl, forceRefresh);
      res.setHeader('Cache-Control', 'public, max-age=120');

      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (acceptEncoding.includes('gzip')) {
        const jsonBuf = Buffer.from(JSON.stringify(parsed), 'utf8');
        const compressed = await gzipAsync(jsonBuf);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.send(compressed);
        return;
      }

      res.json(parsed);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load playlist';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/proxy', async (req, res) => {
    const targetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const hintKey = typeof req.query.hint === 'string' ? req.query.hint.trim() : targetUrl;

    if (!targetUrl) {
      res.status(400).json({ error: 'Missing url parameter' });
      return;
    }

    try {
      const hint = streamHeaderHints.get(targetUrl) ?? streamHeaderHints.get(hintKey);
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': hint?.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      if (hint?.referrer) {
        upstreamHeaders.Referer = hint.referrer;
      }

      const { response, finalUrl } = await safeFetchWithRedirects(targetUrl, upstreamHeaders);
      if (!response.ok) {
        res.status(response.status).json({ error: `Upstream stream returned HTTP ${response.status}` });
        return;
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
          res.status(413).json({ error: 'Manifest exceeds maximum allowed size' });
          return;
        }
        const manifestText = await response.text();
        if (Buffer.byteLength(manifestText, 'utf8') > MAX_MANIFEST_BYTES) {
          res.status(413).json({ error: 'Manifest exceeds maximum allowed size' });
          return;
        }

        if (manifestText.trimStart().startsWith('#EXTM3U')) {
          const rewritten = rewriteManifest(manifestText, finalUrl, hintKey || targetUrl);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.send(rewritten);
          return;
        }

        res.setHeader('Content-Type', contentType || 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(manifestText);
        return;
      }

      const contentLength = Number(response.headers.get('content-length') || '0');
      if (contentLength > MAX_SEGMENT_BYTES) {
        res.status(413).json({ error: 'Media segment exceeds maximum allowed size' });
        return;
      }

      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_SEGMENT_BYTES) {
        res.status(413).json({ error: 'Media segment exceeds maximum allowed size' });
        return;
      }

      res.setHeader('Content-Type', contentType || 'video/mp2t');
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(arrayBuffer));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Stream relay failed';
      res.status(502).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: disableHmr ? false : undefined,
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result) return next();
          const code = result.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled via DISABLE_HMR */'
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.send(code);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Meridian Live listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
