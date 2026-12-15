export interface Channel {
  id: string;
  tvgId: string;
  name: string;
  displayName: string;
  logo: string;
  groups: string[];
  primaryGroup: string;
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
  epgUrl?: string;
}

export interface PlaylistResponse {
  meta: PlaylistMeta;
  channels: Channel[];
}

export type StreamTransportMode = 'auto' | 'direct' | 'relay';

export type NavSection = 'player' | 'favorites' | 'recent' | 'countries' | 'categories';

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
