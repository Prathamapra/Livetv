import {
  parseLanguageIndexM3U,
  parseM3U,
  type LanguageLookup,
  type ParsedM3U,
} from '../../src/lib/m3uParser.ts';
import type { Channel, PlaylistMeta } from '../../src/types/iptv.ts';
import {
  assertPublicHttpUrlWeb,
  safeFetchWithRedirectsWeb,
  type D1Database,
  type PagesFunctionHandler,
} from '../types.ts';

const DEFAULT_PLAYLIST_URL = 'https://iptv-org.github.io/iptv/index.m3u';
const LANGUAGE_INDEX_URL = 'https://iptv-org.github.io/iptv/index.language.m3u';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CHUNK_SIZE = 500;
const MAX_PLAYLIST_BYTES = 15 * 1024 * 1024;

async function readFromD1(db: D1Database, sourceUrl: string): Promise<ParsedM3U | null> {
  const metaRow = await db
    .prepare('SELECT meta_json, fetched_at FROM playlist_meta WHERE source_url = ? LIMIT 1')
    .bind(sourceUrl)
    .first<{ meta_json: string; fetched_at: number }>();

  if (!metaRow || metaRow.fetched_at + CACHE_TTL_MS < Date.now()) {
    return null;
  }

  const chunksResult = await db
    .prepare('SELECT channels_json FROM playlist_chunks WHERE source_url = ? ORDER BY chunk_index ASC')
    .bind(sourceUrl)
    .all<{ channels_json: string }>();

  const rows = chunksResult.results || [];
  if (rows.length === 0) return null;

  const meta = JSON.parse(metaRow.meta_json) as PlaylistMeta;
  const channels: Channel[] = [];
  for (const row of rows) {
    const chunk = JSON.parse(row.channels_json) as Channel[];
    channels.push(...chunk);
  }

  return { meta, channels };
}

async function writeToD1(db: D1Database, sourceUrl: string, parsed: ParsedM3U): Promise<void> {
  const now = Date.now();
  const statements = [
    db.prepare('DELETE FROM playlist_chunks WHERE source_url = ?').bind(sourceUrl),
    db
      .prepare('INSERT OR REPLACE INTO playlist_meta (source_url, meta_json, fetched_at) VALUES (?, ?, ?)')
      .bind(sourceUrl, JSON.stringify(parsed.meta), now),
  ];

  for (let i = 0; i < parsed.channels.length; i += CHUNK_SIZE) {
    const chunkIndex = Math.floor(i / CHUNK_SIZE);
    const slice = parsed.channels.slice(i, i + CHUNK_SIZE);
    statements.push(
      db
        .prepare('INSERT INTO playlist_chunks (source_url, chunk_index, channels_json) VALUES (?, ?, ?)')
        .bind(sourceUrl, chunkIndex, JSON.stringify(slice))
    );
  }

  for (const ch of parsed.channels) {
    if (ch.referrer || ch.userAgent) {
      statements.push(
        db
          .prepare(
            'INSERT OR REPLACE INTO stream_headers (stream_url, referrer, user_agent, updated_at) VALUES (?, ?, ?, ?)'
          )
          .bind(ch.url, ch.referrer ?? null, ch.userAgent ?? null, now)
      );
    }
  }

  // Execute D1 batch in bounded groups to stay well within Worker limits
  for (let i = 0; i < statements.length; i += 50) {
    await db.batch(statements.slice(i, i + 50));
  }
}

async function fetchLanguageLookup(): Promise<LanguageLookup | undefined> {
  try {
    const { response } = await safeFetchWithRedirectsWeb(LANGUAGE_INDEX_URL, {
      'User-Agent': 'OpenStream/1.0',
      Accept: 'audio/x-mpegurl, application/x-mpegurl, text/plain, */*',
    });
    if (!response.ok) return undefined;
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_PLAYLIST_BYTES) {
      return undefined;
    }
    return parseLanguageIndexM3U(text);
  } catch {
    return undefined;
  }
}

export const onRequestGet: PagesFunctionHandler = async (context) => {
  const reqUrl = new URL(context.request.url);
  const requestedUrl = reqUrl.searchParams.get('url')?.trim() || DEFAULT_PLAYLIST_URL;
  const forceRefresh = reqUrl.searchParams.get('refresh') === '1' || reqUrl.searchParams.get('refresh') === 'true';

  try {
    assertPublicHttpUrlWeb(requestedUrl);

    if (!forceRefresh && context.env.DB) {
      const cached = await readFromD1(context.env.DB, requestedUrl);
      if (cached) {
        return Response.json(cached, {
          headers: { 'Cache-Control': 'public, max-age=120' },
        });
      }
    }

    const isIptvOrgFeed = requestedUrl.startsWith('https://iptv-org.github.io/iptv/');
    const [playlistFetch, languageLookup] = await Promise.all([
      safeFetchWithRedirectsWeb(requestedUrl, {
        'User-Agent': 'OpenStream/1.0',
        Accept: 'audio/x-mpegurl, application/x-mpegurl, text/plain, */*',
      }),
      isIptvOrgFeed ? fetchLanguageLookup() : Promise.resolve(undefined),
    ]);

    const { response } = playlistFetch;
    if (!response.ok) {
      return Response.json(
        { error: `Upstream playlist returned HTTP ${response.status}` },
        { status: 400 }
      );
    }

    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_PLAYLIST_BYTES) {
      return Response.json({ error: 'Playlist exceeds maximum allowed size' }, { status: 400 });
    }

    const parsed = parseM3U(text, requestedUrl, languageLookup);

    if (context.env.DB) {
      context.waitUntil(writeToD1(context.env.DB, requestedUrl, parsed));
    }

    return Response.json(parsed, {
      headers: { 'Cache-Control': 'public, max-age=120' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load playlist';
    return Response.json({ error: message }, { status: 400 });
  }
};
