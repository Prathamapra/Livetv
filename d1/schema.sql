-- Cloudflare D1 schema for Open Stream

CREATE TABLE IF NOT EXISTS playlist_meta (
  source_url TEXT PRIMARY KEY,
  meta_json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_chunks (
  source_url TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  channels_json TEXT NOT NULL,
  PRIMARY KEY (source_url, chunk_index)
);

CREATE TABLE IF NOT EXISTS stream_headers (
  stream_url TEXT PRIMARY KEY,
  referrer TEXT,
  user_agent TEXT,
  updated_at INTEGER NOT NULL
);
