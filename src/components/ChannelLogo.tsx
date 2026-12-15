import { useState } from 'react';
import { Tv } from 'lucide-react';

interface ChannelLogoProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export function ChannelLogo({ src, name, size = 'md' }: ChannelLogoProps) {
  const [failed, setFailed] = useState(false);

  const initials =
    name
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'TV';

  const dimensions =
    size === 'sm'
      ? 'w-9 h-9 text-[11px]'
      : size === 'lg'
        ? 'w-12 h-12 text-sm'
        : 'w-10 h-10 text-xs';

  if (!src || failed) {
    return (
      <div
        className={`${dimensions} shrink-0 rounded-md bg-gradient-to-br from-slate-100 to-slate-200 dark:from-[#212736] dark:to-[#141822] border border-slate-300/80 dark:border-white/[0.09] flex items-center justify-center font-display font-semibold tracking-tight text-slate-700 dark:text-slate-200 select-none shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]`}
        aria-hidden="true"
      >
        {initials.length > 0 ? initials : <Tv className="w-4 h-4 text-slate-500 dark:text-slate-400" />}
      </div>
    );
  }

  return (
    <div
      className={`${dimensions} shrink-0 rounded-md bg-gradient-to-br from-white to-slate-100 dark:from-[#1B202C] dark:to-[#131720] border border-slate-200/90 dark:border-white/[0.08] flex items-center justify-center overflow-hidden p-1`}
    >
      <img
        src={src}
        alt={`${name} logo`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain"
      />
    </div>
  );
}
