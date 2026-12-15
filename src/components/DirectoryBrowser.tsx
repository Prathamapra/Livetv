import { useMemo, useState } from 'react';
import { ArrowRight, Globe2, Languages, Layers, Search } from 'lucide-react';

interface DirectoryBrowserProps {
  mode: 'countries' | 'categories' | 'languages';
  countries: Array<{ code: string; name: string; count: number }>;
  categories: Array<{ name: string; count: number }>;
  languages: Array<{ name: string; count: number }>;
  onSelectCountry: (code: string) => void;
  onSelectCategory: (name: string) => void;
  onSelectLanguage: (name: string) => void;
}

export function DirectoryBrowser({
  mode,
  countries,
  categories,
  languages,
  onSelectCountry,
  onSelectCategory,
  onSelectLanguage,
}: DirectoryBrowserProps) {
  const [filterText, setFilterText] = useState('');

  const filteredCountries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)
    );
  }, [countries, filterText]);

  const filteredCategories = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, filterText]);

  const filteredLanguages = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return languages;
    return languages.filter((l) => l.name.toLowerCase().includes(q));
  }, [languages, filterText]);

  const itemsCount =
    mode === 'countries'
      ? filteredCountries.length
      : mode === 'categories'
        ? filteredCategories.length
        : filteredLanguages.length;

  const heading =
    mode === 'countries'
      ? 'Browse by Country'
      : mode === 'categories'
        ? 'Browse by Category'
        : 'Browse by Language';

  const placeholder =
    mode === 'countries'
      ? 'Filter countries...'
      : mode === 'categories'
        ? 'Filter categories...'
        : 'Filter languages...';

  const noun =
    mode === 'countries' ? 'region' : mode === 'categories' ? 'genre' : 'broadcast language';

  const cardClass =
    'group p-4 rounded-xl bg-gradient-to-b from-white to-slate-50/90 dark:from-[#161A24] dark:to-[#10131B] border border-slate-200/90 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20 hover:from-white hover:to-slate-100/90 dark:hover:from-[#1B202C] dark:hover:to-[#141822] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors flex items-center justify-between gap-3 text-left cursor-pointer';

  return (
    <section className="flex flex-col space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/[0.08]">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
            {mode === 'countries' ? (
              <Globe2 className="w-3.5 h-3.5" />
            ) : mode === 'categories' ? (
              <Layers className="w-3.5 h-3.5" />
            ) : (
              <Languages className="w-3.5 h-3.5" />
            )}
            <span>Broadcast Directory</span>
          </div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white tracking-tight">
            {heading}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Select any {noun} to filter the channel guide and begin watching.
          </p>
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-white dark:bg-[#12151C] border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-white/25"
          />
        </div>
      </div>

      {itemsCount === 0 ? (
        <div className="py-16 text-center border border-slate-200 dark:border-white/[0.08] rounded-xl bg-gradient-to-b from-white to-slate-50 dark:from-[#151923] dark:to-[#10131B]">
          <p className="text-sm font-medium text-slate-900 dark:text-white">No matches found</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Try a different search filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {mode === 'countries'
            ? filteredCountries.map((country) => (
                <button
                  key={country.code}
                  type="button"
                  onClick={() => onSelectCountry(country.code)}
                  className={cardClass}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {country.code}
                      </span>
                      <span className="font-medium text-sm text-slate-900 dark:text-white truncate">
                        {country.name}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {country.count.toLocaleString()} channels
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white transition-colors shrink-0" />
                </button>
              ))
            : mode === 'categories'
              ? filteredCategories.map((category) => (
                  <button
                    key={category.name}
                    type="button"
                    onClick={() => onSelectCategory(category.name)}
                    className={cardClass}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-900 dark:text-white truncate">
                        {category.name}
                      </div>
                      <p className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {category.count.toLocaleString()} channels
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white transition-colors shrink-0" />
                  </button>
                ))
              : filteredLanguages.map((language) => (
                  <button
                    key={language.name}
                    type="button"
                    onClick={() => onSelectLanguage(language.name)}
                    className={cardClass}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-900 dark:text-white truncate">
                        {language.name}
                      </div>
                      <p className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {language.count.toLocaleString()} channels
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white transition-colors shrink-0" />
                  </button>
                ))}
        </div>
      )}
    </section>
  );
}
