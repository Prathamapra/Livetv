import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Disc,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Square,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Channel, PlayerTelemetry, RecordedClip, StreamTransportMode } from '../types/iptv.ts';
import { ChannelLogo } from './ChannelLogo.tsx';
import standbyBackdrop from '../assets/images/broadcast_standby_backdrop_1797315861074.jpg';

interface VideoPlayerProps {
  channel: Channel | null;
  isFavorite: boolean;
  onToggleFavorite: (channel: Channel) => void;
  onPrevChannel: () => void;
  onNextChannel: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  theaterMode: boolean;
  onToggleTheaterMode: () => void;
  totalLoadedChannels: number;
  onPickQuickChannel: () => void;
  onRecordingComplete: (clip: RecordedClip) => void;
}

function buildProxyUrl(channel: Channel): string {
  const params = new URLSearchParams({ url: channel.url, hint: channel.url });
  return `/api/proxy?${params.toString()}`;
}

export function VideoPlayer({
  channel,
  isFavorite,
  onToggleFavorite,
  onPrevChannel,
  onNextChannel,
  hasPrev,
  hasNext,
  theaterMode,
  onToggleTheaterMode,
  totalLoadedChannels,
  onPickQuickChannel,
  onRecordingComplete,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const volumeInputRef = useRef<HTMLInputElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartTimeRef = useRef<number>(0);
  const recordChannelRef = useRef<Channel | null>(null);
  const pendingRecordAfterRelayRef = useRef<boolean>(false);

  const [transportMode, setTransportMode] = useState<StreamTransportMode>('auto');
  const [volume, setVolume] = useState<number>(0.85);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showControls, setShowControls] = useState<boolean>(true);
  const [showQualityMenu, setShowQualityMenu] = useState<boolean>(false);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [retryCounter, setRetryCounter] = useState<number>(0);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isPreparingRecord, setIsPreparingRecord] = useState<boolean>(false);
  const [recordDurationSec, setRecordDurationSec] = useState<number>(0);
  const [recordBytes, setRecordBytes] = useState<number>(0);
  const [recordError, setRecordError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<PlayerTelemetry>({
    state: 'idle',
    transportUsed: 'direct',
    currentLevelIndex: -1,
    levels: [],
    audioTracks: [],
    currentAudioTrack: 0,
  });

  const hideControlsTimerRef = useRef<number | null>(null);

  const bumpControlsVisibility = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimerRef.current) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      setShowControls(false);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (hideControlsTimerRef.current) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, []);

  const hasVisibleControls = Boolean(channel) && telemetry.state !== 'error';
  const volumeStateRef = useRef({ volume, isMuted });

  useEffect(() => {
    volumeStateRef.current = { volume, isMuted };
  }, [volume, isMuted]);

  useEffect(() => {
    const input = volumeInputRef.current;
    if (!input || !hasVisibleControls) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      bumpControlsVisibility();

      const direction = e.deltaY < 0 ? 1 : -1;
      const { volume: curVol, isMuted: curMuted } = volumeStateRef.current;
      const base = curMuted ? 0 : curVol;
      const next = Math.min(1, Math.max(0, Math.round((base + direction * 0.05) * 20) / 20));

      setVolume(next);
      if (direction > 0 && curMuted) {
        setIsMuted(false);
      } else if (next === 0 && !curMuted) {
        setIsMuted(true);
      }
    };

    input.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      input.removeEventListener('wheel', handleWheel);
    };
  }, [hasVisibleControls, bumpControlsVisibility]);

  const shouldStartWithRelay = useMemo(() => {
    if (!channel) return false;
    if (transportMode === 'relay') return true;
    if (transportMode === 'direct') return false;
    const isPageHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
    if (isPageHttps && !channel.isHttps) return true;
    if (channel.referrer || channel.userAgent) return true;
    return false;
  }, [channel, transportMode]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !channel) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      setTelemetry({
        state: 'idle',
        transportUsed: 'direct',
        currentLevelIndex: -1,
        levels: [],
        audioTracks: [],
        currentAudioTrack: 0,
      });
      return;
    }

    let cancelled = false;
    let fallbackAttempted = false;

    const cleanupHls = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };

    const startPlayback = (useRelay: boolean) => {
      if (cancelled) return;
      cleanupHls();

      const streamSrc = useRelay ? buildProxyUrl(channel) : channel.url;

      setTelemetry({
        state: 'loading',
        transportUsed: useRelay ? 'relay' : 'direct',
        currentLevelIndex: -1,
        levels: [],
        audioTracks: [],
        currentAudioTrack: 0,
      });

      const lowerUrl = channel.url.toLowerCase();
      const looksLikeDirectFile =
        lowerUrl.endsWith('.mp4') || lowerUrl.endsWith('.webm') || lowerUrl.endsWith('.ogg');

      if (!looksLikeDirectFile && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 30,
          maxBufferLength: 30,
          manifestLoadingTimeOut: 14000,
          levelLoadingTimeOut: 14000,
          fragLoadingTimeOut: 18000,
        });

        hlsRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          if (cancelled) return;
          const levels = data.levels.map((lvl, idx) => ({
            index: idx,
            height: lvl.height || 0,
            width: lvl.width || 0,
            bitrate: lvl.bitrate || 0,
            label: lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)}k`,
          }));

          setTelemetry((prev) => ({
            ...prev,
            levels,
            currentLevelIndex: hls.currentLevel,
          }));

          video.play().catch(() => {
            // Autoplay with sound may be blocked by browser policy; mute and retry cleanly
            if (!video.muted) {
              video.muted = true;
              setIsMuted(true);
              video.play().catch(() => {
                setTelemetry((prev) => ({ ...prev, state: 'paused' }));
              });
            }
          });
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
          if (cancelled) return;
          const lvl = hls.levels[data.level];
          setTelemetry((prev) => ({
            ...prev,
            currentLevelIndex: hls.autoLevelEnabled ? -1 : data.level,
            resolution: lvl?.width && lvl?.height ? `${lvl.width}×${lvl.height}` : prev.resolution,
            bitrateKbps: lvl?.bitrate ? Math.round(lvl.bitrate / 1000) : prev.bitrateKbps,
          }));
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
          if (cancelled) return;
          const tracks = data.audioTracks.map((track, idx) => ({
            index: idx,
            name: track.name || track.lang || `Audio ${idx + 1}`,
            lang: track.lang,
          }));
          setTelemetry((prev) => ({
            ...prev,
            audioTracks: tracks,
            currentAudioTrack: hls.audioTrack,
          }));
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (cancelled || !data.fatal) return;

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }

          // If direct playback failed due to CORS / network / HTTP issues, auto-fallback to server relay
          if (!useRelay && transportMode === 'auto' && !fallbackAttempted) {
            fallbackAttempted = true;
            startPlayback(true);
            return;
          }

          pendingRecordAfterRelayRef.current = false;
          setIsPreparingRecord(false);
          const codeText = data.response?.code ? ` (HTTP ${data.response.code})` : '';
          setTelemetry((prev) => ({
            ...prev,
            state: 'error',
            errorMessage: `Broadcast signal unavailable${codeText}. The upstream station may be offline or geo-restricted.`,
          }));
        });

        hls.loadSource(streamSrc);
        hls.attachMedia(video);
      } else if (!looksLikeDirectFile && video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = streamSrc;
        video.play().catch(() => {
          setTelemetry((prev) => ({ ...prev, state: 'paused' }));
        });
      } else {
        video.src = streamSrc;
        video.play().catch(() => {
          setTelemetry((prev) => ({ ...prev, state: 'paused' }));
        });
      }
    };

    startPlayback(shouldStartWithRelay);

    return () => {
      cancelled = true;
      cleanupHls();
    };
  }, [channel, shouldStartWithRelay, transportMode, retryCounter]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isMuted;
  }, [volume, isMuted]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video || !channel) return;
    if (video.paused) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [channel]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => undefined);
    } else {
      document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore PiP errors
    }
  }, []);

  const handleSelectLevel = (levelIdx: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = levelIdx;
    setTelemetry((prev) => ({ ...prev, currentLevelIndex: levelIdx }));
    setShowQualityMenu(false);
  };

  const handleSelectAudio = (trackIdx: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.audioTrack = trackIdx;
    setTelemetry((prev) => ({ ...prev, currentAudioTrack: trackIdx }));
  };

  const handleJumpToLive = () => {
    const video = videoRef.current;
    const hls = hlsRef.current;
    if (!video) return;
    if (hls && typeof hls.liveSyncPosition === 'number' && hls.liveSyncPosition > 0) {
      video.currentTime = hls.liveSyncPosition;
    } else if (video.seekable.length > 0) {
      video.currentTime = video.seekable.end(video.seekable.length - 1);
    }
    video.play().catch(() => undefined);
  };

  const handleCopyUrl = async () => {
    if (!channel) return;
    try {
      await navigator.clipboard.writeText(channel.url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const stopRecording = useCallback(() => {
    pendingRecordAfterRelayRef.current = false;
    setIsPreparingRecord(false);
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        setIsRecording(false);
      }
    } else {
      setIsRecording(false);
    }
  }, []);

  const startRecording = useCallback(() => {
    const video = videoRef.current;
    if (!video || !channel) return;
    setRecordError(null);

    if (typeof MediaRecorder === 'undefined') {
      setRecordError('Live stream recording is not supported in this browser.');
      return;
    }

    const captureMethod =
      (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream ||
      (video as HTMLVideoElement & { mozCaptureStream?: () => MediaStream }).mozCaptureStream;

    if (!captureMethod) {
      setRecordError('Media capture is not supported in this browser.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = captureMethod.call(video);
    } catch {
      // Cross-origin direct stream cannot be captured without same-origin relay
      if (telemetry.transportUsed !== 'relay') {
        pendingRecordAfterRelayRef.current = true;
        setIsPreparingRecord(true);
        setTransportMode('relay');
        return;
      }
      setRecordError('Unable to capture this stream in your browser.');
      return;
    }

    if (stream.getTracks().length === 0) {
      setRecordError('Wait for the video stream to begin playing before recording.');
      return;
    }

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    const selectedMime = mimeCandidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';

    try {
      const recorder = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime })
        : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      recordChannelRef.current = channel;
      recordStartTimeRef.current = Date.now();
      setRecordDurationSec(0);
      setRecordBytes(0);
      setIsPreparingRecord(false);
      setIsRecording(true);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
          setRecordBytes((prev) => prev + event.data.size);
        }
      };

      recorder.onstop = () => {
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setIsRecording(false);

        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        mediaRecorderRef.current = null;

        if (chunks.length === 0) return;

        const finalMime = recorder.mimeType || selectedMime || 'video/webm';
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size === 0) return;

        const targetChannel = recordChannelRef.current || channel;
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - recordStartTimeRef.current) / 1000)
        );
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const safeSlug = targetChannel.displayName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 40) || 'broadcast';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

        onRecordingComplete({
          id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          channelName: targetChannel.displayName,
          countryName: targetChannel.countryName,
          recordedAt: new Date().toISOString(),
          durationSec,
          sizeBytes: blob.size,
          mimeType: finalMime,
          blobUrl: URL.createObjectURL(blob),
          filename: `meridian_${safeSlug}_${stamp}.${ext}`,
        });
      };

      recorder.onerror = () => {
        setRecordError('Recording stopped unexpectedly due to a media encoder error.');
        stopRecording();
      };

      recorder.start(1000);
      recordTimerRef.current = window.setInterval(() => {
        setRecordDurationSec(Math.floor((Date.now() - recordStartTimeRef.current) / 1000));
      }, 500);
    } catch {
      setIsRecording(false);
      setIsPreparingRecord(false);
      setRecordError('Failed to start media recorder for this stream.');
    }
  }, [channel, telemetry.transportUsed, onRecordingComplete, stopRecording]);

  const toggleRecording = useCallback(() => {
    if (isRecording || isPreparingRecord) {
      stopRecording();
    } else {
      startRecording();
    }
  }, [isRecording, isPreparingRecord, startRecording, stopRecording]);

  // Finalize active recording cleanly when switching channels or unmounting
  useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
    };
  }, [channel?.id]);

  // Keyboard shortcuts when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        onToggleTheaterMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayPause, toggleMute, toggleFullscreen, onToggleTheaterMode]);

  const formattedRecordTimer = `${String(Math.floor(recordDurationSec / 60)).padStart(2, '0')}:${String(
    recordDurationSec % 60
  ).padStart(2, '0')}`;

  return (
    <section className="flex flex-col">
      {/* 16:9 Broadcast Viewport */}
      <div
        ref={containerRef}
        onMouseMove={bumpControlsVisibility}
        onMouseEnter={bumpControlsVisibility}
        className="relative w-full aspect-video bg-[#050608] border border-slate-300/90 dark:border-white/[0.09] shadow-lg shadow-slate-900/10 dark:shadow-none rounded-xl overflow-hidden group select-none"
      >
        <video
          ref={videoRef}
          playsInline
          onClick={togglePlayPause}
          onPlaying={() => {
            const v = videoRef.current;
            setTelemetry((prev) => ({
              ...prev,
              state: 'playing',
              resolution:
                v && v.videoWidth && v.videoHeight ? `${v.videoWidth}×${v.videoHeight}` : prev.resolution,
            }));
            if (pendingRecordAfterRelayRef.current) {
              pendingRecordAfterRelayRef.current = false;
              window.setTimeout(() => startRecording(), 120);
            }
          }}
          onPause={() => setTelemetry((prev) => (prev.state === 'error' ? prev : { ...prev, state: 'paused' }))}
          onWaiting={() =>
            setTelemetry((prev) => (prev.state === 'error' ? prev : { ...prev, state: 'buffering' }))
          }
          onError={() => {
            if (!hlsRef.current && channel) {
              setTelemetry((prev) => ({
                ...prev,
                state: 'error',
                errorMessage: 'This stream format could not be decoded in your browser.',
              }));
            }
          }}
          className="w-full h-full object-contain bg-black cursor-pointer"
        />

        {/* Standby Screen when no channel is selected */}
        {!channel && (
          <div className="absolute inset-0 flex flex-col justify-end p-6 sm:p-10">
            <img
              src={standbyBackdrop}
              alt="Broadcast control room standby"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D11]/95 via-[#0B0D11]/65 to-[#0B0D11]/35" />
            <div className="relative z-10 max-w-xl">
              <p className="text-xs font-mono uppercase tracking-wider text-slate-300 mb-2">
                Broadcast Feed Ready
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white tracking-tight [text-wrap:balance]">
                Select any live television station from the channel guide
              </h1>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Streaming public broadcasts directly from{' '}
                <span className="font-mono text-slate-200">iptv-org/iptv</span>
                {totalLoadedChannels > 0 && (
                  <>
                    {' '}
                    · <span className="font-mono tabular-nums">{totalLoadedChannels.toLocaleString()}</span> channels
                    indexed
                  </>
                )}
              </p>
              <div className="mt-5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={onPickQuickChannel}
                  disabled={totalLoadedChannels === 0}
                  className="px-4 py-2.5 rounded-lg bg-white text-[#0B0D11] text-sm font-semibold hover:bg-slate-200 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Tune First Broadcast
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Loading / Buffering Overlay */}
        {channel && (telemetry.state === 'loading' || telemetry.state === 'buffering') && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center bg-black/50 backdrop-blur-[2px]">
            <div className="w-9 h-9 rounded-full border-2 border-white/20 border-t-white animate-spin" />
            <p className="mt-3 text-xs font-mono text-slate-200 tracking-wide">
              {telemetry.state === 'loading'
                ? telemetry.transportUsed === 'relay'
                  ? 'Connecting via Server Relay...'
                  : 'Tuning Broadcast Stream...'
                : 'Buffering Stream...'}
            </p>
          </div>
        )}

        {/* Error Overlay */}
        {channel && telemetry.state === 'error' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 bg-[#0B0D11]/95 text-center">
            <div className="w-11 h-11 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mb-3">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-white">Signal Unavailable</h2>
            <p className="mt-1.5 text-sm text-slate-400 max-w-md">{telemetry.errorMessage}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setTransportMode(telemetry.transportUsed === 'relay' ? 'direct' : 'relay');
                  setRetryCounter((c) => c + 1);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-[#0B0D11] text-xs font-semibold hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                {telemetry.transportUsed === 'relay' ? 'Retry Direct CDN' : 'Retry via Server Relay'}
              </button>
              <button
                type="button"
                onClick={() => setRetryCounter((c) => c + 1)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/[0.08] text-slate-200 text-xs font-medium hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Stream
              </button>
              {hasNext && (
                <button
                  type="button"
                  onClick={onNextChannel}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/[0.08] text-slate-200 text-xs font-medium hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Next Channel
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Top & Bottom Overlay Controls when Channel Active */}
        {channel && telemetry.state !== 'error' && (
          <>
            {/* Top Scrim */}
            <div
              className={`absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/80 via-black/35 to-transparent pointer-events-none transition-opacity duration-200 ${
                showControls || telemetry.state === 'paused' ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* Top Info Overlay */}
            <div
              className={`absolute inset-x-0 top-0 p-4 flex items-center justify-between gap-4 transition-opacity duration-200 ${
                showControls || telemetry.state === 'paused' ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {telemetry.state === 'playing' && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-mono font-semibold tracking-wider whitespace-nowrap shrink-0">
                    <Radio className="w-3 h-3" />
                    LIVE
                  </span>
                )}
                <span className="text-sm font-medium text-white truncate">{channel.displayName}</span>
                {telemetry.resolution && (
                  <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-300 whitespace-nowrap shrink-0">
                    {telemetry.resolution}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isRecording && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-mono font-semibold tabular-nums whitespace-nowrap">
                    <Square className="w-2.5 h-2.5 fill-current" />
                    REC {formattedRecordTimer}
                  </span>
                )}
                <span className="text-[11px] font-mono text-slate-300 bg-black/50 border border-white/10 px-2 py-1 rounded whitespace-nowrap">
                  {telemetry.transportUsed === 'relay' ? 'Relay Proxy' : 'Direct Stream'}
                </span>
              </div>
            </div>

            {/* Bottom Scrim & Transport Bar */}
            <div
              className={`absolute inset-x-0 bottom-0 pt-12 pb-3 px-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-opacity duration-200 ${
                showControls || telemetry.state === 'paused' || showQualityMenu
                  ? 'opacity-100'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                {/* Left Transport Controls */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={telemetry.state === 'playing' ? 'Pause' : 'Play'}
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-white hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    {telemetry.state === 'playing' ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={isMuted ? 'Unmute' : 'Mute'}
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-white hover:bg-white/15 transition-colors cursor-pointer"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="w-4 h-4" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <input
                      ref={volumeInputRef}
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        const nextVol = Number(e.target.value);
                        setVolume(nextVol);
                        if (nextVol > 0 && isMuted) setIsMuted(false);
                      }}
                      aria-label="Volume"
                      title="Scroll or drag to adjust volume"
                      className="w-16 sm:w-20 accent-white cursor-pointer"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleJumpToLive}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-mono text-slate-200 hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Sync to live edge"
                  >
                    Sync Live
                  </button>
                </div>

                {/* Right Stream Settings & Screen Controls */}
                <div className="flex items-center gap-1.5 relative">
                  {/* Transport Switcher */}
                  <select
                    aria-label="Stream transport mode"
                    value={transportMode}
                    onChange={(e) => setTransportMode(e.target.value as StreamTransportMode)}
                    className="h-8 px-2 rounded bg-black/60 border border-white/15 text-xs text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 cursor-pointer"
                    title="Switch between Direct CDN and Server Relay"
                  >
                    <option value="auto">Auto Route</option>
                    <option value="direct">Direct CDN</option>
                    <option value="relay">Server Relay</option>
                  </select>

                  {/* Quality / Audio Menu */}
                  {(telemetry.levels.length > 0 || telemetry.audioTracks.length > 1) && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowQualityMenu((v) => !v)}
                        aria-label="Stream quality and audio"
                        className="h-8 px-2.5 rounded inline-flex items-center gap-1.5 text-xs font-mono text-slate-200 hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>
                          {telemetry.currentLevelIndex === -1
                            ? 'Auto'
                            : telemetry.levels.find((l) => l.index === telemetry.currentLevelIndex)?.label ||
                              'Auto'}
                        </span>
                      </button>

                      {showQualityMenu && (
                        <div className="absolute right-0 bottom-10 w-52 rounded-lg bg-[#12151C] border border-white/12 p-1.5 shadow-2xl z-30">
                          {telemetry.levels.length > 0 && (
                            <div className="mb-1">
                              <div className="px-2.5 py-1 text-[11px] font-medium text-slate-400">
                                Video Quality
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSelectLevel(-1)}
                                className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between cursor-pointer ${
                                  telemetry.currentLevelIndex === -1
                                    ? 'bg-white/12 text-white font-medium'
                                    : 'text-slate-300 hover:bg-white/[0.06]'
                                }`}
                              >
                                <span>Auto (Adaptive)</span>
                                {telemetry.currentLevelIndex === -1 && <Check className="w-3.5 h-3.5" />}
                              </button>
                              {telemetry.levels
                                .slice()
                                .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
                                .map((lvl) => (
                                  <button
                                    key={lvl.index}
                                    type="button"
                                    onClick={() => handleSelectLevel(lvl.index)}
                                    className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-mono tabular-nums flex items-center justify-between cursor-pointer ${
                                      telemetry.currentLevelIndex === lvl.index
                                        ? 'bg-white/12 text-white font-medium'
                                        : 'text-slate-300 hover:bg-white/[0.06]'
                                    }`}
                                  >
                                    <span>{lvl.label}</span>
                                    <span className="text-[11px] text-slate-400">
                                      {lvl.bitrate ? `${Math.round(lvl.bitrate / 1000)} kbps` : ''}
                                    </span>
                                  </button>
                                ))}
                            </div>
                          )}

                          {telemetry.audioTracks.length > 1 && (
                            <div className="pt-1 border-t border-white/10">
                              <div className="px-2.5 py-1 text-[11px] font-medium text-slate-400">
                                Audio Track
                              </div>
                              {telemetry.audioTracks.map((track) => (
                                <button
                                  key={track.index}
                                  type="button"
                                  onClick={() => handleSelectAudio(track.index)}
                                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between cursor-pointer ${
                                    telemetry.currentAudioTrack === track.index
                                      ? 'bg-white/12 text-white font-medium'
                                      : 'text-slate-300 hover:bg-white/[0.06]'
                                  }`}
                                >
                                  <span className="truncate">{track.name}</span>
                                  {telemetry.currentAudioTrack === track.index && (
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={toggleRecording}
                    disabled={telemetry.state !== 'playing' && !isRecording && !isPreparingRecord}
                    aria-label={isRecording ? 'Stop recording' : 'Record stream'}
                    title={isRecording ? 'Stop recording' : 'Record live stream'}
                    className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                      isRecording
                        ? 'bg-rose-600 text-white hover:bg-rose-500'
                        : 'text-white hover:bg-white/15'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        <span className="tabular-nums">{formattedRecordTimer}</span>
                      </>
                    ) : isPreparingRecord ? (
                      <span>Relay...</span>
                    ) : (
                      <>
                        <Disc className="w-3.5 h-3.5 text-rose-400" />
                        <span className="hidden sm:inline">Rec</span>
                      </>
                    )}
                  </button>

                  {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
                    <button
                      type="button"
                      onClick={togglePip}
                      aria-label="Picture in Picture"
                      className="w-8 h-8 rounded-lg hidden sm:flex items-center justify-center text-white hover:bg-white/15 transition-colors cursor-pointer"
                    >
                      <PictureInPicture2 className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Now Playing Broadcast Bar */}
      {channel && (
        <div className="mt-4 pb-5 border-b border-slate-200 dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <ChannelLogo src={channel.logo} name={channel.displayName} size="lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <h1 className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white truncate">
                  {channel.displayName}
                </h1>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                <span>{channel.countryName}</span>
                {channel.languages?.length > 0 && channel.languages[0] !== 'Unspecified' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{channel.languages.join(', ')}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{channel.groups.join(', ')}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{channel.quality}</span>
                {telemetry.resolution && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-800 dark:text-slate-300">
                      {telemetry.resolution}
                    </span>
                  </>
                )}
                {telemetry.bitrateKbps && telemetry.bitrateKbps > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-800 dark:text-slate-300">
                      {telemetry.bitrateKbps} kbps
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-gradient-to-b from-white to-slate-50 dark:from-[#161A24] dark:to-[#10131B] p-0.5">
              <button
                type="button"
                onClick={onPrevChannel}
                disabled={!hasPrev}
                aria-label="Previous channel"
                className="px-2.5 py-1.5 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-35 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onNextChannel}
                disabled={!hasNext}
                aria-label="Next channel"
                className="px-2.5 py-1.5 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-35 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onToggleFavorite(channel)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isFavorite
                  ? 'bg-gradient-to-b from-amber-500/15 to-amber-500/5 border-amber-500/35 text-amber-700 dark:text-amber-300'
                  : 'bg-gradient-to-b from-white to-slate-50 dark:from-[#161A24] dark:to-[#10131B] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-400 text-amber-500 dark:text-amber-400' : ''}`} />
              <span>{isFavorite ? 'Saved' : 'Save'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-gradient-to-b from-white to-slate-50 dark:from-[#161A24] dark:to-[#10131B] text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Copied' : 'Stream URL'}</span>
            </button>

            <button
              type="button"
              onClick={toggleRecording}
              disabled={telemetry.state !== 'playing' && !isRecording && !isPreparingRecord}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                isRecording
                  ? 'bg-gradient-to-b from-rose-600 to-rose-700 border-rose-500 text-white'
                  : 'bg-gradient-to-b from-white to-slate-50 dark:from-[#161A24] dark:to-[#10131B] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="w-3 h-3 fill-current" />
                  <span className="font-mono tabular-nums">
                    Stop ({formattedRecordTimer} · {(recordBytes / (1024 * 1024)).toFixed(1)} MB)
                  </span>
                </>
              ) : isPreparingRecord ? (
                <span>Preparing Relay...</span>
              ) : (
                <>
                  <Disc className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                  <span>Record</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTheaterMode}
              className="hidden lg:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-gradient-to-b from-white to-slate-50 dark:from-[#161A24] dark:to-[#10131B] text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{theaterMode ? 'Show Guide' : 'Theater'}</span>
            </button>
          </div>
        </div>
      )}

      {recordError && (
        <div className="mt-3 px-3.5 py-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{recordError}</span>
          <button
            type="button"
            onClick={() => setRecordError(null)}
            aria-label="Dismiss recording error"
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </section>
  );
}
