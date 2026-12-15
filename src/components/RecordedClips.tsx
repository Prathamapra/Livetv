import { useState } from 'react';
import { Download, Film, Play, Trash2, X } from 'lucide-react';
import type { RecordedClip } from '../types/iptv.ts';

interface RecordedClipsProps {
  clips: RecordedClip[];
  onDeleteClip: (id: string) => void;
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function RecordedClips({ clips, onDeleteClip }: RecordedClipsProps) {
  const [previewClip, setPreviewClip] = useState<RecordedClip | null>(null);

  if (clips.length === 0) return null;

  return (
    <section aria-label="Recorded stream clips" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film className="w-4 h-4 text-slate-600 dark:text-slate-300" />
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Recorded Clips
          </h2>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {clips.length} {clips.length === 1 ? 'clip' : 'clips'}
        </span>
      </div>

      <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-gradient-to-b from-white to-slate-50/90 dark:from-[#151923] dark:to-[#0F1219] divide-y divide-slate-200/75 dark:divide-white/[0.06] overflow-hidden">
        {clips.map((clip) => (
          <div
            key={clip.id}
            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {clip.channelName}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span>{clip.countryName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatDuration(clip.durationSec)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatBytes(clip.sizeBytes)}</span>
                <span aria-hidden="true">·</span>
                <span>{new Date(clip.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewClip(clip)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-gradient-to-b from-white to-slate-50 dark:from-[#1B202C] dark:to-[#131720] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Preview</span>
              </button>

              <a
                href={clip.blobUrl}
                download={clip.filename}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-b from-slate-800 to-slate-950 dark:from-white dark:to-slate-200 text-white dark:text-[#0B0D11] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  if (previewClip?.id === clip.id) setPreviewClip(null);
                  onDeleteClip(clip.id);
                }}
                aria-label={`Delete recording of ${clip.channelName}`}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Inline Clip Preview Modal */}
      {previewClip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clip-preview-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-black/80 backdrop-blur-sm"
          onClick={() => setPreviewClip(null)}
        >
          <div
            className="w-full max-w-3xl rounded-xl bg-gradient-to-b from-white to-slate-50 dark:from-[#161A24] dark:to-[#10131B] border border-slate-200 dark:border-white/[0.12] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3
                  id="clip-preview-title"
                  className="font-display text-base font-semibold text-slate-900 dark:text-white truncate"
                >
                  {previewClip.channelName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {formatDuration(previewClip.durationSec)} · {formatBytes(previewClip.sizeBytes)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewClip(null)}
                aria-label="Close preview"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="w-full aspect-video rounded-lg overflow-hidden bg-black border border-slate-300/80 dark:border-white/[0.08]">
              <video
                src={previewClip.blobUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewClip(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                Close
              </button>
              <a
                href={previewClip.blobUrl}
                download={previewClip.filename}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-b from-slate-800 to-slate-950 dark:from-white dark:to-slate-200 text-white dark:text-[#0B0D11] text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download File</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
