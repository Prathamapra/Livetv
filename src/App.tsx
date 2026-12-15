import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { Channel, NavSection, PlaylistMeta, PlaylistResponse } from './types/iptv.ts';
import { VideoPlayer } from './components/VideoPlayer.tsx';
import { ChannelGuide, type GuideTab } from './components/ChannelGuide.tsx';
import { DirectoryBrowser } from './components/DirectoryBrowser.tsx';
import { StreamModal } from './components/StreamModal.tsx';
import { ChannelLogo } from './components/ChannelLogo.tsx';

const DEFAULT_M3U_URL = 'https://iptv-org.github.io/iptv/index.m3u';
const STORAGE_FAVS_KEY = 'meridian_live_favorites_v1';
const STORAGE_RECENT_KEY = 'meridian_live_recent_v1';
const STORAGE_ACTIVE_ID_KEY = 'meridian_live_active_channel_v1';

function readStoredChannels(key: string): Channel[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [playlistUrl, setPlaylistUrl] = useState<string>(DEFAULT_M3U_URL);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [meta, setMeta] = useState<PlaylistMeta | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [navSection, setNavSection] = useState<NavSection>('player');
  const [guideTab, setGuideTab] = useState<GuideTab>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedCountry, setSelectedCountry] = useState<string>('ALL');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('ALL');
  const [theaterMode, setTheaterMode] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  const [favorites, setFavorites] = useState<Channel[]>(() => readStoredChannels(STORAGE_FAVS_KEY));
  const [recentChannels, setRecentChannels] = useState<Channel[]>(() =>
    readStoredChannels(STORAGE_RECENT_KEY)
  );
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FAVS_KEY, JSON.stringify(favorites));
    } catch {
      // ignore storage quota errors
    }
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(recentChannels));
    } catch {
      // ignore storage quota errors
    }
  }, [recentChannels]);

  const fetchPlaylist = useCallback(async (sourceUrl: string, forceRefresh = false) => {
    setIsLoading(true);
    setLoadError(null);
    setPlaylistUrl(sourceUrl);

    try {
      const params = new URLSearchParams({ url: sourceUrl });
      if (forceRefresh) params.set('refresh', '1');

      const res = await fetch(`/api/playlist?${params.toString()}`);
      const data = (await res.json()) as PlaylistResponse & { error?: string };

      if (!res.ok) {
        throw new Error(data.error || `Playlist request failed (${res.status})`);
      }

      setChannels(data.channels);
      setMeta(data.meta);

      // Restore previous active channel if present in loaded playlist
      const storedId = localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
      if (storedId) {
        const matched = data.channels.find((ch) => ch.id === storedId);
        if (matched) {
          setActiveChannel((prev) => prev ?? matched);
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to fetch playlist');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPlaylist(DEFAULT_M3U_URL);
  }, [fetchPlaylist]);

  const handleSelectChannel = useCallback((channel: Channel) => {
    setActiveChannel(channel);
    setNavSection('player');
    try {
      localStorage.setItem(STORAGE_ACTIVE_ID_KEY, channel.id);
    } catch {
      // ignore
    }
    setRecentChannels((prev) => {
      const deduped = prev.filter((item) => item.id !== channel.id);
      return [channel, ...deduped].slice(0, 30);
    });
  }, []);

  const handleToggleFavorite = useCallback((channel: Channel) => {
    setFavorites((prev) => {
      const exists = prev.some((item) => item.id === channel.id);
      if (exists) {
        return prev.filter((item) => item.id !== channel.id);
      }
      return [channel, ...prev];
    });
  }, []);

  const handlePlayDirectStream = useCallback(
    (url: string, title: string) => {
      const customChannel: Channel = {
        id: `custom_${Date.now()}`,
        tvgId: '',
        name: title,
        displayName: title,
        logo: '',
        groups: ['Custom'],
        primaryGroup: 'Custom',
        languages: ['Unspecified'],
        primaryLanguage: 'Unspecified',
        countryCode: 'INT',
        countryName: 'Custom Stream',
        quality: 'Live',
        url,
        isHttps: url.toLowerCase().startsWith('https://'),
      };
      handleSelectChannel(customChannel);
    },
    [handleSelectChannel]
  );

  // Sync top-bar quick tabs with Channel Guide tab
  const handleNavClick = (section: NavSection) => {
    setNavSection(section);
    if (section === 'favorites') {
      setGuideTab('favorites');
    } else if (section === 'player') {
      if (guideTab !== 'all') setGuideTab('all');
    }
  };

  const baseList = useMemo(() => {
    if (guideTab === 'favorites') return favorites;
    if (guideTab === 'recent') return recentChannels;
    return channels;
  }, [guideTab, favorites, recentChannels, channels]);

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseList.filter((ch) => {
      if (selectedCategory !== 'ALL' && !ch.groups.includes(selectedCategory)) {
        return false;
      }
      if (selectedCountry !== 'ALL' && ch.countryCode !== selectedCountry) {
        return false;
      }
      if (selectedLanguage !== 'ALL' && !(ch.languages || []).includes(selectedLanguage)) {
        return false;
      }
      if (q) {
        const matchesName = ch.displayName.toLowerCase().includes(q);
        const matchesGroup = ch.primaryGroup.toLowerCase().includes(q);
        const matchesCountry =
          ch.countryName.toLowerCase().includes(q) || ch.countryCode.toLowerCase().includes(q);
        const matchesLanguage = (ch.languages || []).some((l) => l.toLowerCase().includes(q));
        if (!matchesName && !matchesGroup && !matchesCountry && !matchesLanguage) {
          return false;
        }
      }
      return true;
    });
  }, [baseList, searchQuery, selectedCategory, selectedCountry, selectedLanguage]);

  const activeIndex = useMemo(() => {
    if (!activeChannel) return -1;
    return filteredChannels.findIndex((c) => c.id === activeChannel.id);
  }, [filteredChannels, activeChannel]);

  const handlePrevChannel = useCallback(() => {
    if (filteredChannels.length === 0) return;
    if (activeIndex > 0) {
      handleSelectChannel(filteredChannels[activeIndex - 1]);
    }
  }, [filteredChannels, activeIndex, handleSelectChannel]);

  const handleNextChannel = useCallback(() => {
    if (filteredChannels.length === 0) return;
    if (activeIndex >= 0 && activeIndex < filteredChannels.length - 1) {
      handleSelectChannel(filteredChannels[activeIndex + 1]);
    } else if (activeIndex === -1) {
      handleSelectChannel(filteredChannels[0]);
    }
  }, [filteredChannels, activeIndex, handleSelectChannel]);

  const handlePickQuickChannel = useCallback(() => {
    if (filteredChannels.length > 0) {
      handleSelectChannel(filteredChannels[0]);
    } else if (channels.length > 0) {
      handleSelectChannel(channels[0]);
    }
  }, [filteredChannels, channels, handleSelectChannel]);

  // Featured channels from the current filtered list (or popular News/Sports/Music) for quick switching below player
  const quickSwitchChannels = useMemo(() => {
    if (recentChannels.length > 0 && guideTab !== 'all') {
      return recentChannels.slice(0, 6);
    }
    return filteredChannels.slice(0, 6);
  }, [filteredChannels, recentChannels, guideTab]);

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F1F5F9] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-white/[0.08] bg-[#0B0D11]/95 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => handleNavClick('player')}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Meridian Live
          </button>

          {/* Zone 2: 5 single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: 'player', label: 'Live Player' },
                { id: 'favorites', label: 'Favorites' },
                { id: 'countries', label: 'Countries' },
                { id: 'categories', label: 'Categories' },
                { id: 'languages', label: 'Languages' },
              ] as const
            ).map((item) => {
              const active = navSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
                    active
                      ? 'text-white border-white'
                      : 'text-slate-400 border-transparent hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="px-4 py-2 rounded-lg bg-white text-[#0B0D11] text-xs font-semibold hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Stream
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Strip (below header on small screens only) */}
      <div className="md:hidden border-b border-white/[0.08] px-4 py-2 flex items-center gap-4 overflow-x-auto">
        {(
          [
            { id: 'player', label: 'Player' },
            { id: 'favorites', label: 'Favorites' },
            { id: 'countries', label: 'Countries' },
            { id: 'categories', label: 'Categories' },
            { id: 'languages', label: 'Languages' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleNavClick(item.id)}
            className={`text-xs font-medium whitespace-nowrap shrink-0 py-1 ${
              navSection === item.id ? 'text-white underline underline-offset-4' : 'text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Broadcast Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 sm:py-6">
        <div className="flex flex-col lg:flex-row items-start gap-6">
          {/* Primary Content Viewport */}
          <div className="flex-1 min-w-0 w-full space-y-6">
            {navSection === 'countries' || navSection === 'categories' || navSection === 'languages' ? (
              <DirectoryBrowser
                mode={navSection}
                countries={meta?.countries || []}
                categories={meta?.categories || []}
                languages={meta?.languages || []}
                onSelectCountry={(code) => {
                  setSelectedCountry(code);
                  setGuideTab('all');
                  setNavSection('player');
                }}
                onSelectCategory={(cat) => {
                  setSelectedCategory(cat);
                  setGuideTab('all');
                  setNavSection('player');
                }}
                onSelectLanguage={(lang) => {
                  setSelectedLanguage(lang);
                  setGuideTab('all');
                  setNavSection('player');
                }}
              />
            ) : (
              <>
                <VideoPlayer
                  channel={activeChannel}
                  isFavorite={activeChannel ? favoriteIds.has(activeChannel.id) : false}
                  onToggleFavorite={handleToggleFavorite}
                  onPrevChannel={handlePrevChannel}
                  onNextChannel={handleNextChannel}
                  hasPrev={activeIndex > 0}
                  hasNext={
                    filteredChannels.length > 0 &&
                    (activeIndex === -1 || activeIndex < filteredChannels.length - 1)
                  }
                  theaterMode={theaterMode}
                  onToggleTheaterMode={() => setTheaterMode((v) => !v)}
                  totalLoadedChannels={channels.length}
                  onPickQuickChannel={handlePickQuickChannel}
                />

                {/* Quick Switcher Row */}
                {quickSwitchChannels.length > 0 && (
                  <section aria-label="Quick channel switch" className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-sm font-semibold text-slate-200">
                        {guideTab === 'favorites'
                          ? 'Saved Stations'
                          : guideTab === 'recent'
                            ? 'Recently Watched'
                            : 'Up Next in Current Filter'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => fetchPlaylist(playlistUrl, true)}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>Refresh Feed</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {quickSwitchChannels.map((ch) => {
                        const isActive = ch.id === activeChannel?.id;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => handleSelectChannel(ch)}
                            className={`p-3 rounded-lg border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-white/[0.08] border-white/25'
                                : 'bg-[#12151C] border-white/[0.08] hover:border-white/15 hover:bg-[#171B24]'
                            }`}
                          >
                            <ChannelLogo src={ch.logo} name={ch.displayName} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-white truncate">
                                {ch.displayName}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                                {ch.countryName} · {ch.primaryGroup}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Flat Playlist Summary Strip */}
                {meta && (
                  <section
                    aria-label="Playlist directory summary"
                    className="pt-4 border-t border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 gap-4"
                  >
                    <div>
                      <div className="text-xs text-slate-400">Indexed Channels</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
                        {meta.totalChannels.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Countries</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
                        {meta.countries.length.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Categories</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
                        {meta.categories.length.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Languages</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
                        {(meta.languages?.length ?? 0).toLocaleString()}
                      </div>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>

          {/* Right Channel Guide Sidebar (hidden in Theater mode on desktop unless browsing directory) */}
          {(!theaterMode ||
            navSection === 'countries' ||
            navSection === 'categories' ||
            navSection === 'languages') && (
            <ChannelGuide
              channels={channels}
              filteredChannels={filteredChannels}
              activeChannelId={activeChannel?.id ?? null}
              favoriteIds={favoriteIds}
              guideTab={guideTab}
              onGuideTabChange={(tab) => {
                setGuideTab(tab);
                if (navSection === 'favorites') {
                  setNavSection('player');
                }
              }}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              selectedCategory={selectedCategory}
              onCategoryChange={setSelectedCategory}
              selectedCountry={selectedCountry}
              onCountryChange={setSelectedCountry}
              selectedLanguage={selectedLanguage}
              onLanguageChange={setSelectedLanguage}
              categories={meta?.categories || []}
              countries={meta?.countries || []}
              languages={meta?.languages || []}
              onSelectChannel={handleSelectChannel}
              onToggleFavorite={handleToggleFavorite}
              isLoading={isLoading}
              loadError={loadError}
              onRetryLoad={() => fetchPlaylist(playlistUrl, true)}
            />
          )}
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-white/[0.08] mt-8">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-500">
          <div className="truncate max-w-full">
            Source: <span className="font-mono text-slate-400">{playlistUrl}</span>
          </div>
          <div className="whitespace-nowrap shrink-0">
            Shortcuts: Space Play/Pause · M Mute · F Fullscreen · T Theater · / Search
          </div>
        </div>
      </footer>

      {isModalOpen && (
        <StreamModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          currentPlaylistUrl={playlistUrl}
          onLoadPlaylist={(url, refresh) => fetchPlaylist(url, refresh)}
          onPlayDirectStream={handlePlayDirectStream}
        />
      )}
    </div>
  );
}
