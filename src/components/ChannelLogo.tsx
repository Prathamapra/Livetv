import { useState } from 'react';
import { Tv } from 'lucide-react';

interface ChannelLogoProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export function ChannelLogo({ src, name, size = 'md' }: ChannelLogoProps) {
  const [failed, setFailed] = useState(false);

  const initials = name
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
        className={`${dimensions} shrink-0 rounded-md bg-[#1B202C] border border-white/[0.08] flex items-center justify-center font-display font-semibold tracking-tight text-slate-300 select-none`}
        aria-hidden="true"
      >
        {initials.length > 0 ? initials : <Tv className="w-4 h-4 text-slate-400" />}
      </div>
    );
  }

  return (
    <div
      className={`${dimensions} shrink-0 rounded-md bg-[#161A24] border border-white/[0.08] flex items-center justify-center overflow-hidden p-1`}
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
