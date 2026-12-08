export interface YtPlayerInstance {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  cueVideoById(opts: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  mute(): void;
  unMute(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getPlaybackRate(): number;
  getVideoData?(): { video_id?: string; title?: string; author?: string; isLive?: boolean };
  destroy(): void;
}

export interface YtGlobal {
  Player: new (
    el: string | HTMLElement,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (ev: { target: YtPlayerInstance }) => void;
        onStateChange?: (ev: { data: number; target: YtPlayerInstance }) => void;
        onError?: (ev: { data: number }) => void;
      };
    }
  ) => YtPlayerInstance;
}

export function loadYouTubeIframeApi(): Promise<YtGlobal> {
  const win = window as unknown as {
    YT?: YtGlobal;
    onYouTubeIframeAPIReady?: () => void;
    __meYtPromise?: Promise<YtGlobal>;
  };

  if (win.YT && typeof win.YT.Player === 'function') {
    return Promise.resolve(win.YT);
  }
  if (win.__meYtPromise) {
    return win.__meYtPromise;
  }

  win.__meYtPromise = new Promise<YtGlobal>((resolve, reject) => {
    const previousCallback = win.onYouTubeIframeAPIReady;
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    let settled = false;
    const cleanup = () => {
      window.clearTimeout(timeout);
      script.onerror = null;
      if (win.onYouTubeIframeAPIReady === ready) win.onYouTubeIframeAPIReady = previousCallback;
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      script.remove();
      win.__meYtPromise = undefined;
      reject(new Error(message));
    };
    const ready = () => {
      if (settled) return;
      if (!win.YT || typeof win.YT.Player !== 'function') {
        fail('YouTube player failed to initialize.');
        return;
      }
      settled = true;
      cleanup();
      resolve(win.YT);
      try { previousCallback?.(); } catch {}
    };
    const timeout = window.setTimeout(() =>
      fail('YouTube player timed out. Check your network connection and try again.'), 15000);
    win.onYouTubeIframeAPIReady = ready;
    script.onerror = () => fail('Unable to load YouTube player script. Check your internet connection.');
    // A failed or timed-out script must not prevent a genuine retry.
    document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').forEach((node) => node.remove());
    document.head.appendChild(script);
  });

  return win.__meYtPromise;
}

export function describeYouTubeErrorCode(code?: number): string {
  if (code === 101 || code === 150) {
    return 'The creator has disabled embedded playback for this video outside YouTube.';
  }
  if (code === 100) {
    return 'This video was removed or marked private on YouTube.';
  }
  if (code === 2 || code === 5) {
    return 'YouTube could not play this link right now. Verify the URL and try again.';
  }
  return `YouTube could not load this video${code ? ` (code ${code})` : ''}.`;
}
