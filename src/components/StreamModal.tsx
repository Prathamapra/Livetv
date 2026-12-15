import { useState, type FormEvent } from 'react';
import { Play, RefreshCw, X } from 'lucide-react';

interface StreamModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPlaylistUrl: string;
  onLoadPlaylist: (url: string, forceRefresh?: boolean) => void;
  onPlayDirectStream: (url: string, title: string) => void;
}

const PRESET_PLAYLISTS = [
  {
    label: 'iptv-org Full Index (All Global Channels)',
    url: 'https://iptv-org.github.io/iptv/index.m3u',
  },
  {
    label: 'iptv-org English Language',
    url: 'https://iptv-org.github.io/iptv/languages/eng.m3u',
  },
  {
    label: 'iptv-org News Category',
    url: 'https://iptv-org.github.io/iptv/categories/news.m3u',
  },
  {
    label: 'iptv-org Music Category',
    url: 'https://iptv-org.github.io/iptv/categories/music.m3u',
  },
  {
    label: 'iptv-org Sports Category',
    url: 'https://iptv-org.github.io/iptv/categories/sports.m3u',
  },
];

export function StreamModal({
  isOpen,
  onClose,
  currentPlaylistUrl,
  onLoadPlaylist,
  onPlayDirectStream,
}: StreamModalProps) {
  const [tab, setTab] = useState<'playlist' | 'stream'>('playlist');
  const [playlistInput, setPlaylistInput] = useState(currentPlaylistUrl);
  const [streamInput, setStreamInput] = useState('');
  const [streamTitle, setStreamTitle] = useState('');
  const [validationError, setValidationError] = useState('');

  if (!isOpen) return null;

  const validateHttpUrl = (raw: string): boolean => {
    try {
      const parsed = new URL(raw.trim());
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setValidationError('');

    if (tab === 'playlist') {
      if (!validateHttpUrl(playlistInput)) {
        setValidationError('Enter a valid http:// or https:// M3U playlist URL.');
        return;
      }
      onLoadPlaylist(playlistInput.trim(), true);
      onClose();
    } else {
      if (!validateHttpUrl(streamInput)) {
        setValidationError('Enter a valid http:// or https:// HLS (.m3u8) stream URL.');
        return;
      }
      onPlayDirectStream(streamInput.trim(), streamTitle.trim() || 'Custom Broadcast Stream');
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stream-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-[#12151C] border border-white/[0.12] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
          <h2 id="stream-modal-title" className="font-display text-lg font-semibold text-white">
            Open Stream or Playlist
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="mt-4 grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B0D11] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              setTab('playlist');
              setValidationError('');
            }}
            className={`py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              tab === 'playlist' ? 'bg-[#1D222E] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            M3U Playlist Source
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('stream');
              setValidationError('');
            }}
            className={`py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              tab === 'stream' ? 'bg-[#1D222E] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Direct HLS Stream
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {tab === 'playlist' ? (
            <>
              <div>
                <label htmlFor="playlist-url-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Playlist URL (.m3u / .m3u8)
                </label>
                <input
                  id="playlist-url-input"
                  type="url"
                  value={playlistInput}
                  onChange={(e) => setPlaylistInput(e.target.value)}
                  placeholder="https://iptv-org.github.io/iptv/index.m3u"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0D11] border border-white/[0.1] text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-slate-400 mb-2">Official iptv-org Feeds</p>
                <div className="space-y-1.5">
                  {PRESET_PLAYLISTS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setPlaylistInput(preset.url)}
                      className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        playlistInput === preset.url
                          ? 'bg-white/[0.08] border-white/25 text-white'
                          : 'bg-[#0B0D11] border-white/[0.06] text-slate-300 hover:border-white/15'
                      }`}
                    >
                      <span className="font-medium truncate">{preset.label}</span>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">Select</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label htmlFor="stream-url-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Stream URL (.m3u8)
                </label>
                <input
                  id="stream-url-input"
                  type="url"
                  value={streamInput}
                  onChange={(e) => setStreamInput(e.target.value)}
                  placeholder="https://example.com/live/stream.m3u8"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0D11] border border-white/[0.1] text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
                />
              </div>
              <div>
                <label htmlFor="stream-title-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Station Name (Optional)
                </label>
                <input
                  id="stream-title-input"
                  type="text"
                  value={streamTitle}
                  onChange={(e) => setStreamTitle(e.target.value)}
                  placeholder="Custom Broadcast Channel"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0D11] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
                />
              </div>
            </>
          )}

          {validationError && <p className="text-xs text-rose-400">{validationError}</p>}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-white/[0.08] text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-[#0B0D11] text-xs font-semibold hover:bg-slate-200 transition-colors cursor-pointer"
            >
              {tab === 'playlist' ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Load Playlist</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play Stream</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
