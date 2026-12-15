import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import type { Channel } from '../types/iptv.ts';
import { ChannelLogo } from './ChannelLogo.tsx';

export type GuideTab = 'all' | 'favorites' | 'recent';

interface ChannelGuideProps {
  channels: Channel[];
  filteredChannels: Channel[];
  activeChannelId: string | null;
  favoriteIds: Set<string>;
  guideTab: GuideTab;
  onGuideTabChange: (tab: GuideTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedCategory: string;
  onCategoryChange: (cat: string) => void;
  selectedCountry: string;
  onCountryChange: (code: string) => void;
  selectedLanguage: string;
  onLanguageChange: (lang: string) => void;
  categories: Array<{ name: string; count: number }>;
  countries: Array<{ code: string; name: string; count: number }>;
  languages: Array<{ name: string; count: number }>;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channel: Channel) => void;
  isLoading: boolean;
  loadError: string | null;
  onRetryLoad: () => void;
}

const ROW_HEIGHT = 60;
const OVERSCAN = 8;

export function ChannelGuide({
  filteredChannels,
  activeChannelId,
  favoriteIds,
  guideTab,
  onGuideTabChange,
  searchQuery,
  onSearchChange,
  selectedCategory,
  onCategoryChange,
  selectedCountry,
  onCountryChange,
  selectedLanguage,
  onLanguageChange,
  categories,
  countries,
  languages,
  onSelectChannel,
  onToggleFavorite,
  isLoading,
  loadError,
  onRetryLoad,
}: ChannelGuideProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(560);

  // Measure scroll viewport height
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateSize = () => setViewportHeight(el.clientHeight || 560);
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset scroll when filters change
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [guideTab, searchQuery, selectedCategory, selectedCountry, selectedLanguage]);

  // '/' keyboard shortcut focuses channel search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { startIndex, endIndex, totalHeight, visibleItems } = useMemo(() => {
    const total = filteredChannels.length;
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
    const end = Math.min(total, start + visibleCount);
    return {
      startIndex: start,
      endIndex: end,
      totalHeight: total * ROW_HEIGHT,
      visibleItems: filteredChannels.slice(start, end),
    };
  }, [filteredChannels, scrollTop, viewportHeight]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategory !== 'ALL' ||
    selectedCountry !== 'ALL' ||
    selectedLanguage !== 'ALL';

  return (
    <aside
      aria-label="Channel Guide"
      className="w-full lg:w-[390px] xl:w-[420px] shrink-0 bg-gradient-to-b from-white to-slate-50/95 dark:from-[#151923] dark:to-[#0F1219] border border-slate-200/90 dark:border-white/[0.08] shadow-sm shadow-slate-900/[0.04] dark:shadow-none rounded-xl flex flex-col h-[540px] lg:h-[calc(100vh-148px)] lg:sticky lg:top-6 overflow-hidden"
    >
      {/* Header & Tabs */}
      <div className="p-4 border-b border-slate-200/80 dark:border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Channel Guide
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {filteredChannels.length.toLocaleString()} stations
          </span>
        </div>

        {/* Segmented Filter Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100/90 dark:bg-[#0B0D11] border border-slate-200/80 dark:border-white/[0.06]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'favorites', label: 'Favorites' },
              { id: 'recent', label: 'Recent' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onGuideTabChange(tab.id)}
              className={`py-1.5 px-2 rounded-md text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                guideTab === tab.id
                  ? 'bg-gradient-to-b from-white to-slate-50 text-slate-900 shadow-xs border border-slate-200/80 dark:border-transparent dark:from-[#222836] dark:to-[#191E2A] dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search channels, countries, genres..."
            aria-label="Search channels"
            className="w-full h-10 pl-9 pr-8 rounded-lg bg-white dark:bg-[#0B0D11] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-white/25 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 dark:hover:text-white p-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category, Country & Language Selectors */}
        <div className="grid grid-cols-3 gap-1.5">
          <select
            aria-label="Filter by category"
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="h-9 px-2 rounded-lg bg-white dark:bg-[#0B0D11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-white/25 truncate cursor-pointer"
          >
            <option value="ALL">All Genres</option>
            {categories.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name} ({cat.count.toLocaleString()})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by country"
            value={selectedCountry}
            onChange={(e) => onCountryChange(e.target.value)}
            className="h-9 px-2 rounded-lg bg-white dark:bg-[#0B0D11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-white/25 truncate cursor-pointer"
          >
            <option value="ALL">All Countries</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.count.toLocaleString()})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by language"
            value={selectedLanguage}
            onChange={(e) => onLanguageChange(e.target.value)}
            className="h-9 px-2 rounded-lg bg-white dark:bg-[#0B0D11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-white/25 truncate cursor-pointer"
          >
            <option value="ALL">All Languages</option>
            {languages.map((lang) => (
              <option key={lang.name} value={lang.name}>
                {lang.name} ({lang.count.toLocaleString()})
              </option>
            ))}
          </select>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-0.5">
            <span className="truncate">
              Active filters:{' '}
              {[
                selectedCategory !== 'ALL' ? selectedCategory : null,
                selectedCountry !== 'ALL'
                  ? countries.find((c) => c.code === selectedCountry)?.name || selectedCountry
                  : null,
                selectedLanguage !== 'ALL' ? selectedLanguage : null,
                searchQuery.trim() ? `"${searchQuery.trim()}"` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onCategoryChange('ALL');
                onCountryChange('ALL');
                onLanguageChange('ALL');
              }}
              className="text-slate-900 dark:text-slate-200 hover:underline underline-offset-2 shrink-0 ml-2 font-medium cursor-pointer"
            >
              Reset
            </button>
          </div>
        )}
      </div>

      {/* Virtualized Channel List */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto broadcast-scroll relative"
      >
        {isLoading ? (
          <div className="p-3 space-y-2">
            {Array.from({ length: 10 }).map((_, i) => (
              <div
                key={i}
                className="h-[52px] rounded-lg bg-slate-200/70 dark:bg-white/[0.04] animate-pulse flex items-center gap-3 px-3"
              >
                <div className="w-9 h-9 rounded-md bg-slate-300/70 dark:bg-white/[0.06] shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-2/3 rounded bg-slate-300/80 dark:bg-white/[0.08]" />
                  <div className="h-2.5 w-1/3 rounded bg-slate-300/50 dark:bg-white/[0.05]" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="p-6 text-center flex flex-col items-center justify-center h-full">
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Failed to load playlist
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-xs">{loadError}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="mt-4 px-4 py-2 rounded-lg bg-gradient-to-b from-slate-800 to-slate-950 dark:from-white dark:to-slate-200 text-white dark:text-[#0B0D11] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              Retry Fetch
            </button>
          </div>
        ) : filteredChannels.length === 0 ? (
          <div className="p-6 text-center flex flex-col items-center justify-center h-full">
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              {guideTab === 'favorites'
                ? 'No saved channels yet'
                : guideTab === 'recent'
                  ? 'No recently watched channels'
                  : 'No matching channels'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-xs">
              {guideTab === 'favorites'
                ? 'Click the star icon on any station to save it here for quick tuning.'
                : guideTab === 'recent'
                  ? 'Stations you play will appear here automatically.'
                  : 'Try clearing your search term or switching country, language, and category filters.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  onCategoryChange('ALL');
                  onCountryChange('ALL');
                  onLanguageChange('ALL');
                }}
                className="mt-4 px-4 py-2 rounded-lg bg-slate-200/80 dark:bg-white/[0.08] text-slate-800 dark:text-white text-xs font-medium hover:bg-slate-200 dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            <div
              style={{
                transform: `translateY(${startIndex * ROW_HEIGHT}px)`,
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
              }}
            >
              {visibleItems.map((ch) => {
                const isActive = ch.id === activeChannelId;
                const isFav = favoriteIds.has(ch.id);
                return (
                  <div
                    key={ch.id}
                    style={{ height: `${ROW_HEIGHT}px` }}
                    className={`px-3 flex items-center justify-between gap-2.5 border-b border-slate-200/70 dark:border-white/[0.05] transition-colors ${
                      isActive
                        ? 'bg-gradient-to-r from-slate-900/[0.07] to-slate-900/[0.02] dark:from-white/[0.11] dark:to-white/[0.03]'
                        : 'hover:bg-slate-100/80 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectChannel(ch)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left py-2 cursor-pointer"
                    >
                      <ChannelLogo src={ch.logo} name={ch.displayName} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-sm truncate ${
                              isActive
                                ? 'font-semibold text-slate-950 dark:text-white'
                                : 'font-medium text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {ch.displayName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          <span>{ch.countryCode}</span>
                          {ch.primaryLanguage && ch.primaryLanguage !== 'Unspecified' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{ch.primaryLanguage}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{ch.primaryGroup}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{ch.quality}</span>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(ch);
                      }}
                      aria-label={isFav ? `Remove ${ch.displayName} from favorites` : `Save ${ch.displayName} to favorites`}
                      className="w-8 h-8 rounded-md flex items-center justify-center text-slate-400 hover:text-amber-500 dark:hover:text-amber-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] shrink-0 transition-colors cursor-pointer"
                    >
                      <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-500 dark:text-amber-400' : ''}`} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
