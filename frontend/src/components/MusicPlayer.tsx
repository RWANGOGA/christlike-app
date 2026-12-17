'use client';
/* Persistent worship-music mini player (Third-Morning style).
   The provider lives in the root layout so playback survives navigation;
   the bar renders itself when a queue is loaded. Lock-screen/HEADSET
   controls are wired through the Media Session API. */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { API_URL } from '@/lib/api';
import { isAppRoute } from '@/lib/nav';
import { Play, Pause, SkipBack, SkipForward, X, Volume2 } from 'lucide-react';

export interface PlayableSong {
  id: number;
  title: string;
  artist: string;
  audio_url: string;
  artwork_url?: string | null;
  duration_seconds?: number | null;
}

interface MusicPlayerApi {
  playQueue: (songs: PlayableSong[], startIndex?: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (t: number) => void;
  setVolume: (v: number) => void;
  close: () => void;
  isOpen: boolean;
  isPlaying: boolean;
  current: PlayableSong | null;
  time: number;
  duration: number;
  volume: number;
}

const MusicPlayerContext = createContext<MusicPlayerApi | null>(null);

export function useMusicPlayer(): MusicPlayerApi {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) throw new Error('useMusicPlayer must be used inside <MusicPlayerProvider>');
  return ctx;
}

export default function MusicPlayerProvider({ children }: { children: React.ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // In the app shell the sidebar is fixed on the left (md+); keep the bar
  // beside it so it doesn't cover Account Settings / Sign Out.
  const besideSidebar = isAppRoute(usePathname());
  const [queue, setQueue] = useState<PlayableSong[]>([]);
  const [index, setIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  // Bumped on every playQueue so re-playing the same song (e.g. after it ended) restarts it.
  const [playToken, setPlayToken] = useState(0);

  const current = queue[index] ?? null;

  // Keep the queue in a ref so `advance` stays identity-stable for callbacks
  const queueRef = useRef<PlayableSong[]>([]);
  useEffect(() => { queueRef.current = queue; }, [queue]);

  const advance = useCallback((delta: number) => {
    const len = queueRef.current.length;
    setIndex((i) => {
      const nextIndex = i + delta;
      return nextIndex < 0 || nextIndex >= len ? i : nextIndex;
    });
  }, []);

  // Attach element events once
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setTime(el.currentTime);
    const onMeta = () => setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    const onEnd = () => advance(1);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('ended', onEnd);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('ended', onEnd);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, index]);

  // Load + play whenever the selected song changes
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !current) return;
    setTime(0);
    setDuration(0);
    el.src = current.audio_url;
    el.volume = volume;
    el.play().catch(() => setIsPlaying(false));
    // Best-effort play tick (public endpoint, no auth needed)
    fetch(`${API_URL}/api/music/${current.id}/play`, { method: 'POST' }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, playToken]);

  // Media Session: lock-screen / headset controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (current) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: 'CHRIST-LIKE Worship',
        artwork: current.artwork_url
          ? [{ src: current.artwork_url, sizes: '512x512' }]
          : [],
      });
      navigator.mediaSession.setActionHandler('play', () => audioRef.current?.play());
      navigator.mediaSession.setActionHandler('pause', () => audioRef.current?.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => advance(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => advance(1));
    } else {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.setActionHandler('play', null);
      navigator.mediaSession.setActionHandler('pause', null);
    }
  }, [current, advance]);

  const api: MusicPlayerApi = {
    playQueue: (songs, startIndex = 0) => {
      if (!songs.length) return;
      setQueue(songs);
      setIndex(Math.min(startIndex, songs.length - 1));
      setPlayToken((t) => t + 1);
    },
    toggle: () => {
      const el = audioRef.current;
      if (!el) return;
      if (el.paused) el.play().catch(() => {});
      else el.pause();
    },
    next: () => advance(1),
    prev: () => advance(-1),
    seek: (t) => {
      const el = audioRef.current;
      if (el) el.currentTime = t;
    },
    setVolume: (v) => {
      setVolumeState(v);
      if (audioRef.current) audioRef.current.volume = v;
    },
    close: () => {
      audioRef.current?.pause();
      setQueue([]);
      setIndex(0);
    },
    isOpen: !!current,
    isPlaying,
    current,
    time,
    duration,
    volume,
  };

  const fmt = (n: number) => {
    if (!Number.isFinite(n)) return '0:00';
    const m = Math.floor(n / 60);
    const s = Math.floor(n % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <MusicPlayerContext.Provider value={api}>
      {children}
      <audio ref={audioRef} preload="metadata" className="hidden" />
      {current && (
        <div className={`fixed bottom-0 right-0 left-0 ${besideSidebar ? 'md:left-64' : ''} z-50 bg-[#23213A] text-[#FBF7EE] shadow-[0_-4px_20px_rgba(0,0,0,0.25)]`}>
          {/* seek bar */}
          <input
            type="range"
            min={0}
            max={duration || current.duration_seconds || 0}
            value={time}
            onChange={(e) => api.seek(Number(e.target.value))}
            className="w-full h-1 accent-[#E3A857] cursor-pointer"
            aria-label="Seek"
          />
          <div className="flex items-center gap-3 px-3 sm:px-6 py-2.5">
            {current.artwork_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={current.artwork_url} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
            ) : (
              <div className="w-10 h-10 rounded-lg bg-[#E3A857]/20 flex items-center justify-center flex-shrink-0 text-[#E3A857] font-bold">♪</div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{current.title}</p>
              <p className="text-xs text-[#FBF7EE]/50 truncate">{current.artist}</p>
            </div>
            <span className="hidden sm:block text-xs text-[#FBF7EE]/50 tabular-nums">
              {fmt(time)} / {fmt(duration || current.duration_seconds || 0)}
            </span>
            <div className="flex items-center gap-1.5">
              <button onClick={api.prev} className="p-2 rounded-full hover:bg-[#FBF7EE]/10" aria-label="Previous">
                <SkipBack className="w-4 h-4" fill="currentColor" />
              </button>
              <button
                onClick={api.toggle}
                className="w-10 h-10 rounded-full bg-[#E3A857] flex items-center justify-center hover:bg-[#E3A857]/90"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 text-[#171B33]" fill="currentColor" />
                ) : (
                  <Play className="w-4 h-4 text-[#171B33] ml-0.5" fill="currentColor" />
                )}
              </button>
              <button onClick={api.next} className="p-2 rounded-full hover:bg-[#FBF7EE]/10" aria-label="Next">
                <SkipForward className="w-4 h-4" fill="currentColor" />
              </button>
            </div>
            <div className="hidden md:flex items-center gap-2 w-28">
              <Volume2 className="w-4 h-4 text-[#FBF7EE]/50" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => api.setVolume(Number(e.target.value))}
                className="w-full h-1 accent-[#E3A857]"
                aria-label="Volume"
              />
            </div>
            <button onClick={api.close} className="p-2 rounded-full hover:bg-[#FBF7EE]/10 text-[#FBF7EE]/60" aria-label="Close player">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </MusicPlayerContext.Provider>
  );
}
