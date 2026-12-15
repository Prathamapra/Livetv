import type { Channel, PlaylistMeta } from '../types/iptv.ts';

const regionFormatter = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

const EXTRA_REGION_NAMES: Record<string, string> = {
  UK: 'United Kingdom',
  INT: 'International',
  EU: 'Europe',
  XX: 'International',
};

export function resolveCountryName(code: string): string {
  const upper = code.toUpperCase();
  if (!upper) return 'International';
  if (EXTRA_REGION_NAMES[upper]) return EXTRA_REGION_NAMES[upper];
  if (upper.length === 2 && regionFormatter) {
    try {
      const resolved = regionFormatter.of(upper);
      if (resolved && resolved !== upper) return resolved;
    } catch {
      // ignore invalid ISO region codes
    }
  }
  return upper;
}

function extractAttr(header: string, attrName: string): string {
  const regex = new RegExp(`${attrName}="([^"]*)"`, 'i');
  const match = header.match(regex);
  return match ? match[1].trim() : '';
}

function extractCountryCode(tvgId: string): string {
  if (!tvgId) return 'INT';
  const beforeAt = tvgId.split('@')[0];
  const dotParts = beforeAt.split('.');
  if (dotParts.length >= 2) {
    const candidate = dotParts[dotParts.length - 1].trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(candidate)) {
      return candidate;
    }
  }
  return 'INT';
}

function extractQualityAndCleanName(rawName: string, tvgId: string): { displayName: string; quality: string } {
  let quality = '';
  const resMatch = rawName.match(/\((\d{3,4}p)\)/i);
  if (resMatch) {
    quality = resMatch[1].toLowerCase();
  } else if (tvgId.includes('@')) {
    const tag = tvgId.split('@')[1]?.trim().toUpperCase();
    if (tag === 'HD' || tag === 'FHD' || tag === 'UHD' || tag === '4K' || tag === 'SD') {
      quality = tag;
    }
  }

  const displayName = rawName
    .replace(/\s*\(\d{3,4}p\)/gi, '')
    .replace(/\s*\[(?:Geo-blocked|Not 24\/7)\]/gi, '')
    .trim();

  return {
    displayName: displayName || rawName.trim() || 'Untitled Channel',
    quality: quality || 'Live',
  };
}

function hashId(input: string, index: number): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `ch_${(h >>> 0).toString(36)}_${index}`;
}

export interface LanguageLookup {
  byUrl: Map<string, string[]>;
  byTvgId: Map<string, string[]>;
}

export function parseLanguageIndexM3U(content: string): LanguageLookup {
  const lines = content.split(/\r?\n/);
  const byUrlSets = new Map<string, Set<string>>();
  const byTvgIdSets = new Map<string, Set<string>>();

  let currentExtInf = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      currentExtInf = line;
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (/^https?:\/\//i.test(line) && currentExtInf) {
      const commaIdx = currentExtInf.lastIndexOf(',');
      const attrPart = commaIdx >= 0 ? currentExtInf.slice(0, commaIdx) : currentExtInf;
      const tvgId = extractAttr(attrPart, 'tvg-id');
      const groupRaw = extractAttr(attrPart, 'group-title');

      if (groupRaw) {
        const langs = groupRaw
          .split(';')
          .map((l) => l.trim())
          .filter((l) => l && l.toLowerCase() !== 'undefined');

        if (langs.length > 0) {
          let urlSet = byUrlSets.get(line);
          if (!urlSet) {
            urlSet = new Set<string>();
            byUrlSets.set(line, urlSet);
          }
          for (const lang of langs) urlSet.add(lang);

          if (tvgId) {
            let idSet = byTvgIdSets.get(tvgId);
            if (!idSet) {
              idSet = new Set<string>();
              byTvgIdSets.set(tvgId, idSet);
            }
            for (const lang of langs) idSet.add(lang);
          }
        }
      }
      currentExtInf = '';
    } else {
      currentExtInf = '';
    }
  }

  const byUrl = new Map<string, string[]>();
  for (const [k, v] of byUrlSets.entries()) {
    byUrl.set(k, Array.from(v));
  }
  const byTvgId = new Map<string, string[]>();
  for (const [k, v] of byTvgIdSets.entries()) {
    byTvgId.set(k, Array.from(v));
  }

  return { byUrl, byTvgId };
}

export interface ParsedM3U {
  meta: PlaylistMeta;
  channels: Channel[];
}

export function parseM3U(content: string, sourceUrl: string, languageLookup?: LanguageLookup): ParsedM3U {
  const lines = content.split(/\r?\n/);
  const channels: Channel[] = [];
  const categoryCounts = new Map<string, number>();
  const countryCounts = new Map<string, { name: string; count: number }>();
  const languageCounts = new Map<string, number>();

  let epgUrl = '';
  let currentExtInf = '';
  let currentReferrer = '';
  let currentUserAgent = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      const urlMatch = line.match(/(?:x-tvg-url|url-tvg)="([^"]*)"/i);
      if (urlMatch) {
        epgUrl = urlMatch[1].trim();
      }
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      currentExtInf = line;
      currentReferrer = extractAttr(line, 'http-referrer');
      currentUserAgent = extractAttr(line, 'http-user-agent');
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length);
      if (opt.toLowerCase().startsWith('http-referrer=')) {
        currentReferrer = opt.slice('http-referrer='.length).trim();
      } else if (opt.toLowerCase().startsWith('http-user-agent=')) {
        currentUserAgent = opt.slice('http-user-agent='.length).trim();
      }
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    // Stream URL line
    if (/^https?:\/\//i.test(line)) {
      const commaIdx = currentExtInf.lastIndexOf(',');
      const attrPart = commaIdx >= 0 ? currentExtInf.slice(0, commaIdx) : currentExtInf;
      const rawName = commaIdx >= 0 ? currentExtInf.slice(commaIdx + 1).trim() : 'Channel ' + (channels.length + 1);

      const tvgId = extractAttr(attrPart, 'tvg-id');
      const logo = extractAttr(attrPart, 'tvg-logo');
      const groupTitleRaw = extractAttr(attrPart, 'group-title');
      const tvgLanguageRaw = extractAttr(attrPart, 'tvg-language');

      const groups = groupTitleRaw
        ? groupTitleRaw
            .split(';')
            .map((g) => g.trim())
            .filter(Boolean)
        : ['General'];

      const inlineLanguages = tvgLanguageRaw
        ? tvgLanguageRaw
            .split(/[;,]/)
            .map((l) => l.trim())
            .filter(Boolean)
        : [];

      const matchedLanguages =
        inlineLanguages.length > 0
          ? inlineLanguages
          : languageLookup?.byUrl.get(line) ??
            (tvgId ? languageLookup?.byTvgId.get(tvgId) : undefined) ??
            [];

      const languages = matchedLanguages.length > 0 ? matchedLanguages : ['Unspecified'];
      const primaryLanguage = languages[0];

      const primaryGroup = groups[0] || 'General';
      const countryCode = extractCountryCode(tvgId);
      const countryName = resolveCountryName(countryCode);
      const { displayName, quality } = extractQualityAndCleanName(rawName, tvgId);

      const channel: Channel = {
        id: hashId(`${tvgId}|${line}`, channels.length),
        tvgId,
        name: rawName,
        displayName,
        logo,
        groups,
        primaryGroup,
        languages,
        primaryLanguage,
        countryCode,
        countryName,
        quality,
        url: line,
        isHttps: line.toLowerCase().startsWith('https://'),
        ...(currentReferrer ? { referrer: currentReferrer } : {}),
        ...(currentUserAgent ? { userAgent: currentUserAgent } : {}),
      };

      channels.push(channel);

      for (const g of groups) {
        categoryCounts.set(g, (categoryCounts.get(g) ?? 0) + 1);
      }

      for (const lang of languages) {
        if (lang !== 'Unspecified') {
          languageCounts.set(lang, (languageCounts.get(lang) ?? 0) + 1);
        }
      }

      const existingCountry = countryCounts.get(countryCode);
      if (existingCountry) {
        existingCountry.count += 1;
      } else {
        countryCounts.set(countryCode, { name: countryName, count: 1 });
      }

      currentExtInf = '';
      currentReferrer = '';
      currentUserAgent = '';
    } else {
      currentExtInf = '';
      currentReferrer = '';
      currentUserAgent = '';
    }
  }

  const categories = Array.from(categoryCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const countries = Array.from(countryCounts.entries())
    .map(([code, data]) => ({ code, name: data.name, count: data.count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const languages = Array.from(languageCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    meta: {
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      totalChannels: channels.length,
      categories,
      countries,
      languages,
      ...(epgUrl ? { epgUrl } : {}),
    },
    channels,
  };
}
