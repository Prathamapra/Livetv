export interface Channel {
  id: string;
  tvgId: string;
  name: string;
  displayName: string;
  logo: string;
  groups: string[];
  primaryGroup: string;
  languages: string[];
  primaryLanguage: string;
  countryCode: string;
  countryName: string;
  quality: string;
  url: string;
  isHttps: boolean;
  referrer?: string;
  userAgent?: string;
}

export interface PlaylistMeta {
  sourceUrl: string;
  fetchedAt: string;
  totalChannels: number;
  categories: Array<{ name: string; count: number }>;
  countries: Array<{ code: string; name: string; count: number }>;
  languages: Array<{ name: string; count: number }>;
  epgUrl?: string;
}

export interface PlaylistResponse {
  meta: PlaylistMeta;
  channels: Channel[];
}

export type StreamTransportMode = 'auto' | 'direct' | 'relay';

export type NavSection = 'player' | 'favorites' | 'countries' | 'categories' | 'languages';

export interface PlayerTelemetry {
  state: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';
  transportUsed: 'direct' | 'relay';
  resolution?: string;
  bitrateKbps?: number;
  currentLevelIndex: number;
  levels: Array<{ index: number; height: number; width: number; bitrate: number; label: string }>;
  audioTracks: Array<{ index: number; name: string; lang?: string }>;
  currentAudioTrack: number;
  errorMessage?: string;
}

export interface RecordedClip {
  id: string;
  channelName: string;
  countryName: string;
  recordedAt: string;
  durationSec: number;
  sizeBytes: number;
  mimeType: string;
  blobUrl: string;
  filename: string;
}
