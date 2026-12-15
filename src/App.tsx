import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, RefreshCw, Sun } from 'lucide-react';
import type { Channel, NavSection, PlaylistMeta, PlaylistResponse, RecordedClip } from './types/iptv.ts';
import { VideoPlayer } from './components/VideoPlayer.tsx';
import { ChannelGuide, type GuideTab } from './components/ChannelGuide.tsx';
import { DirectoryBrowser } from './components/DirectoryBrowser.tsx';
import { StreamModal } from './components/StreamModal.tsx';
import { ChannelLogo } from './components/ChannelLogo.tsx';
import { RecordedClips } from './components/RecordedClips.tsx';

const DEFAULT_M3U_URL = 'https://iptv-org.github.io/iptv/index.m3u';
const STORAGE_FAVS_KEY = 'meridian_live_favorites_v1';
const STORAGE_RECENT_KEY = 'meridian_live_recent_v1';
const STORAGE_ACTIVE_ID_KEY = 'meridian_live_active_channel_v1';
const STORAGE_THEME_KEY = 'meridian_live_theme_v1';

type ThemeMode = 'light' | 'dark';

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access issues
  }
  return 'dark';
}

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
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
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
  const [recordedClips, setRecordedClips] = useState<RecordedClip[]>([]);
  const recordedClipsRef = useRef<RecordedClip[]>([]);

  useEffect(() => {
    recordedClipsRef.current = recordedClips;
  }, [recordedClips]);

  useEffect(() => {
    return () => {
      for (const clip of recordedClipsRef.current) {
        URL.revokeObjectURL(clip.blobUrl);
      }
    };
  }, []);

  const handleRecordingComplete = useCallback((clip: RecordedClip) => {
    setRecordedClips((prev) => [clip, ...prev]);
  }, []);

  const handleDeleteClip = useCallback((clipId: string) => {
    setRecordedClips((prev) => {
      const target = prev.find((c) => c.id === clipId);
      if (target) {
        URL.revokeObjectURL(target.blobUrl);
      }
      return prev.filter((c) => c.id !== clipId);
    });
  }, []);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore storage access issues
    }
  }, [theme]);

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

  const quickSwitchChannels = useMemo(() => {
    if (recentChannels.length > 0 && guideTab !== 'all') {
      return recentChannels.slice(0, 6);
    }
    return filteredChannels.slice(0, 6);
  }, [filteredChannels, recentChannels, guideTab]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#F7F9FC] via-[#EEF2F8] to-[#E5ECF5] dark:from-[#080A0F] dark:via-[#0C1018] dark:to-[#121724] text-slate-900 dark:text-[#F1F5F9] flex flex-col relative transition-colors duration-200">
      {/* Subtle Ambient Studio Sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_75%_55%_at_50%_-10%,rgba(30,41,59,0.06),transparent)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_-10%,rgba(148,163,184,0.09),transparent)]"
      />

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="relative z-20 border-b border-slate-200/90 dark:border-white/[0.08] bg-gradient-to-b from-white/95 to-slate-50/90 dark:from-[#0E1118]/95 dark:to-[#0B0D12]/90 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => handleNavClick('player')}
            className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Stream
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
                      ? 'text-slate-950 border-slate-900 dark:text-white dark:border-white'
                      : 'text-slate-600 border-transparent hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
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
              className="px-4 py-2 rounded-lg bg-gradient-to-b from-slate-800 to-slate-950 dark:from-white dark:to-slate-200 text-white dark:text-[#0B0D11] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 shadow-xs cursor-pointer"
            >
              Open Stream
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Strip */}
      <div className="relative z-10 md:hidden border-b border-slate-200 dark:border-white/[0.08] bg-white/75 dark:bg-[#0D1017]/80 px-4 py-2 flex items-center gap-4 overflow-x-auto">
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
              navSection === item.id
                ? 'text-slate-950 dark:text-white underline underline-offset-4'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Broadcast Workspace */}
      <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-5">
        {/* Workspace Toolbar: Feed context + Light/Dark Theme Switcher */}
        <div className="mb-4 flex items-center justify-between gap-4">
          <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
            <span>Global IPTV Broadcast Console</span>
            {meta && (
              <>
                <span aria-hidden="true" className="mx-2">
                  ·
                </span>
                <span className="font-mono tabular-nums">
                  {meta.totalChannels.toLocaleString()} channels
                </span>
                <span aria-hidden="true" className="mx-2 hidden sm:inline">
                  ·
                </span>
                <span className="hidden sm:inline font-mono tabular-nums">
                  {meta.languages.length} languages
                </span>
              </>
            )}
          </div>

          <div
            role="group"
            aria-label="Color theme"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-[#12151C] border border-slate-300/70 dark:border-white/[0.08] shrink-0"
          >
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                theme === 'light'
                  ? 'bg-gradient-to-b from-white to-slate-50 text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                theme === 'dark'
                  ? 'bg-gradient-to-b from-[#232938] to-[#181C27] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </button>
          </div>
        </div>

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
                  onRecordingComplete={handleRecordingComplete}
                />

                <RecordedClips clips={recordedClips} onDeleteClip={handleDeleteClip} />

                {/* Quick Switcher Row */}
                {quickSwitchChannels.length > 0 && (
                  <section aria-label="Quick channel switch" className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {guideTab === 'favorites'
                          ? 'Saved Stations'
                          : guideTab === 'recent'
                            ? 'Recently Watched'
                            : 'Up Next in Current Filter'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => fetchPlaylist(playlistUrl, true)}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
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
                            className={`p-3 rounded-lg border text-left flex items-center gap-3 transition-colors cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] ${
                              isActive
                                ? 'bg-gradient-to-r from-slate-900/[0.07] to-white border-slate-300 dark:from-white/[0.11] dark:to-[#131722] dark:border-white/25'
                                : 'bg-gradient-to-b from-white to-slate-50/90 border-slate-200/90 hover:border-slate-300 dark:from-[#161A24] dark:to-[#10131B] dark:border-white/[0.08] dark:hover:border-white/15'
                            }`}
                          >
                            <ChannelLogo src={ch.logo} name={ch.displayName} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                {ch.displayName}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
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
                    className="pt-4 border-t border-slate-200 dark:border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 gap-4"
                  >
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Indexed Channels</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {meta.totalChannels.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Countries</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {meta.countries.length.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Categories</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {meta.categories.length.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Languages</div>
                      <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {(meta.languages?.length ?? 0).toLocaleString()}
                      </div>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>

          {/* Right Channel Guide Sidebar */}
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
      <footer className="relative z-10 border-t border-slate-200 dark:border-white/[0.08] mt-8 bg-white/50 dark:bg-transparent">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0 max-w-full">
            <span className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
              This was built by thamapra
            </span>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
              ·
            </span>
            <div className="inline-flex items-center gap-1 shrink-0">
              <a
                href="https://github.com/Prathamapra"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                title="GitHub"
                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" className="w-4 h-4 fill-current">
                  <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.69-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                </svg>
              </a>
              <a
                href="https://www.instagram.com/thamapra/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                title="Instagram"
                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                  <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                </svg>
              </a>
              <a
                href="https://www.linkedin.com/in/pratham-bhat-1826302aa?utm_source=share_via&utm_content=profile&utm_medium=member_android"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="LinkedIn"
                title="LinkedIn"
                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" className="w-4 h-4 fill-current">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286ZM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065Zm1.782 13.019H3.555V9h3.564v11.452ZM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003Z" />
                </svg>
              </a>
            </div>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600 hidden sm:inline">
              ·
            </span>
            <span className="truncate max-w-xs sm:max-w-md">
              Source: <span className="font-mono text-slate-700 dark:text-slate-400">{playlistUrl}</span>
            </span>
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
