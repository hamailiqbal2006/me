import React, { useEffect, useRef, useState } from 'react';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeTextInput } from '../components/primitives/FormControls';
import { MeVideoControlBar, MeProgressBar } from '../components/primitives/DisplayAndDomainPrimitives';
import { MeIcon } from '../icons/MeIcon';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayer }) => void;
            onStateChange?: (event: { data: number; target: YTPlayer }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState: Record<string, number>;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  destroy: () => void;
}

const STATE_NAMES: Record<number, string> = {
  [-1]: 'UNSTARTED (-1)',
  0: 'ENDED (0)',
  1: 'PLAYING (1)',
  2: 'PAUSED (2)',
  3: 'BUFFERING (3)',
  5: 'CUED (5)',
};

const ERROR_NAMES: Record<number, string> = {
  2: 'Invalid video parameter (2)',
  5: 'HTML5 player error (5)',
  100: 'Video not found / private (100)',
  101: 'Embedding disabled by owner (101)',
  150: 'Embedding disabled by owner (150)',
  153: 'Restricted origin / player config error (153)',
};

export const YouTubeSpikeLab: React.FC<{ reduced?: boolean }> = ({ reduced }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);

  const [videoId, setVideoId] = useState('M7lc1UVf-VE'); // Official YouTube API Demo Video
  const [segmentStartSec, setSegmentStartSec] = useState(5);
  const [segmentEndSec, setSegmentEndSec] = useState(20);
  const [savedResumeSec, setSavedResumeSec] = useState(5);

  const [apiReady, setApiReady] = useState(Boolean(window.YT?.Player));
  const [playerReady, setPlayerReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [lastStateLabel, setLastStateLabel] = useState('INITIALIZING');
  const [lastError, setLastError] = useState<string | null>(null);
  const [boundaryTriggered, setBoundaryTriggered] = useState(false);
  const [eventLog, setEventLog] = useState<string[]>([]);

  const boundaryLockedRef = useRef(false);

  const appendLog = (msg: string) => {
    const stamp = new Date().toLocaleTimeString('en-GB', { hour12: false });
    setEventLog((prev) => [`[${stamp}] ${msg}`, ...prev].slice(0, 24));
  };

  // Load official YouTube IFrame Player API once
  useEffect(() => {
    if (window.YT?.Player) {
      setApiReady(true);
      return;
    }
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      setApiReady(true);
      appendLog('YouTube IFrame API ready');
    };
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        setLastError('Failed to load https://www.youtube.com/iframe_api (network or CSP block)');
        appendLog('ERROR: Failed to load IFrame API script');
      };
      document.head.appendChild(tag);
    }
  }, []);

  // Initialize player instance inside WebView2
  useEffect(() => {
    if (!apiReady || !containerRef.current || !window.YT?.Player) return;

    setPlayerReady(false);
    setLastError(null);
    boundaryLockedRef.current = false;
    setBoundaryTriggered(false);

    const validIdPattern = /^[A-Za-z0-9_-]{11}$/;
    if (!validIdPattern.test(videoId)) {
      setLastError(`Invalid YouTube Video ID "${videoId}" (must match 11-character ID policy).`);
      appendLog(`Validation blocked invalid ID "${videoId}"`);
      return;
    }

    const mountNode = document.createElement('div');
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(mountNode);

    let player: YTPlayer;
    try {
      player = new window.YT.Player(mountNode, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (ev) => {
            playerRef.current = ev.target;
            setPlayerReady(true);
            const dur = ev.target.getDuration() || 0;
            setDurationSec(dur);
            appendLog(`Player ready: video=${videoId}, duration=${dur.toFixed(1)}s`);
          },
          onStateChange: (ev) => {
            const label = STATE_NAMES[ev.data] ?? `STATE(${ev.data})`;
            setLastStateLabel(label);
            setPlaying(ev.data === 1);
            const dur = ev.target.getDuration() || 0;
            if (dur > 0) setDurationSec(dur);
            const cur = ev.target.getCurrentTime() || 0;
            setCurrentSec(cur);
            setSavedResumeSec(Math.floor(cur));
            appendLog(`State -> ${label} @ ${cur.toFixed(2)}s`);
          },
          onError: (ev) => {
            const desc = ERROR_NAMES[ev.data] ?? `Unknown YouTube error (${ev.data})`;
            setLastError(desc);
            setPlaying(false);
            appendLog(`YouTube Error -> ${desc}`);
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastError(`Player initialization failed: ${msg}`);
      appendLog(`Caught player init error: ${msg}`);
      return;
    }

    playerRef.current = player;
    return () => {
      try {
        player.destroy();
      } catch {
        // Ignore cleanup noise if iframe already detached
      }
      playerRef.current = null;
    };
  }, [apiReady, videoId]);

  // Poll content playhead and enforce segment boundary auto-pause
  useEffect(() => {
    if (!playing || !playerRef.current) return;
    const id = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      const cur = p.getCurrentTime();
      setCurrentSec(cur);
      setSavedResumeSec(Math.floor(cur));

      if (cur >= segmentEndSec && !boundaryLockedRef.current) {
        boundaryLockedRef.current = true;
        p.pauseVideo();
        setPlaying(false);
        setBoundaryTriggered(true);
        appendLog(
          `SEGMENT BOUNDARY REACHED (${cur.toFixed(2)}s >= ${segmentEndSec}s) -> Auto-paused for Assessment transition`
        );
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [playing, segmentEndSec]);

  const segSpan = Math.max(1, segmentEndSec - segmentStartSec);
  const segProgress = Math.max(0, Math.min(100, ((currentSec - segmentStartSec) / segSpan) * 100));

  const handleTogglePlay = () => {
    if (!playerRef.current) return;
    if (playing) {
      playerRef.current.pauseVideo();
    } else {
      if (currentSec >= segmentEndSec) {
        boundaryLockedRef.current = false;
        setBoundaryTriggered(false);
        playerRef.current.seekTo(segmentStartSec, true);
      }
      playerRef.current.playVideo();
    }
  };

  const handleSeekRelative = (delta: number) => {
    if (!playerRef.current) return;
    const target = Math.max(0, currentSec + delta);
    if (target < segmentEndSec) {
      boundaryLockedRef.current = false;
      setBoundaryTriggered(false);
    }
    playerRef.current.seekTo(target, true);
    setCurrentSec(target);
    appendLog(`Seek -> ${target.toFixed(1)}s`);
  };

  return (
    <div className="me-asymmetric-2col" style={{ alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div
          style={{
            position: 'relative',
            width: '100%',
            minHeight: 270,
            aspectRatio: '16 / 9',
            background: '#111111',
            border: '1px solid var(--border-strong)',
          }}
        >
          <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
          {lastError && (
            <div
              role="alert"
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(17, 17, 17, 0.92)',
                color: 'var(--me-ivory)',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: '12px',
              }}
            >
              <span className="type-label" style={{ color: 'var(--me-vermilion)' }}>
                COMPLIANT EMBED FALLBACK
              </span>
              <div className="type-section">{lastError}</div>
              <p className="type-caption" style={{ color: '#B7B3A8', margin: 0 }}>
                Creator embedding restrictions (101/150) or origin restrictions (153) are respected
                without bypasses. Compliant fallback: launch in external browser with segment timer.
              </p>
            </div>
          )}
        </div>

        <MeVideoControlBar
          playing={playing}
          currentSec={currentSec}
          segmentEndSec={segmentEndSec}
          onTogglePlay={handleTogglePlay}
          onSeekRelative={handleSeekRelative}
          onBookmark={() => appendLog(`Bookmark saved @ ${currentSec.toFixed(1)}s`)}
        />

        <MeProgressBar
          label={`Segment Progress (${segmentStartSec}s -> ${segmentEndSec}s)`}
          value={segProgress}
          accent={boundaryTriggered ? 'var(--me-mineral)' : 'var(--me-cobalt)'}
          reduced={reduced}
        />

        {boundaryTriggered && (
          <div
            style={{
              padding: '14px 16px',
              background: 'var(--me-mineral)',
              color: '#111111',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span className="type-caption" style={{ fontWeight: 700 }}>
              SEGMENT BOUNDARY PAUSED — Ready for Grounded Assessment
            </span>
            <MeButton
              variant="secondary"
              size="sm"
              onClick={() => {
                boundaryLockedRef.current = false;
                setBoundaryTriggered(false);
                playerRef.current?.seekTo(segmentStartSec, true);
              }}
            >
              Reset Segment
            </MeButton>
          </div>
        )}
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          padding: '20px',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="type-label" style={{ color: 'var(--accent-learn)' }}>
            S02 TELEMETRY & CONTROLS
          </span>
          <span className="type-timer" style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
            {playerReady ? lastStateLabel : 'WAITING'}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div style={{ padding: '12px', background: 'var(--surface-sunken)', border: '1px solid var(--border-hairline)' }}>
            <div className="type-label" style={{ color: 'var(--ink-muted)' }}>DURATION</div>
            <div className="type-timer" style={{ fontSize: '1.35rem', marginTop: 4 }}>
              {durationSec.toFixed(1)}s
            </div>
          </div>
          <div style={{ padding: '12px', background: 'var(--surface-sunken)', border: '1px solid var(--border-hairline)' }}>
            <div className="type-label" style={{ color: 'var(--ink-muted)' }}>RESUME MARKER</div>
            <div className="type-timer" style={{ fontSize: '1.35rem', marginTop: 4 }}>
              {savedResumeSec}s
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 90px', gap: '10px' }}>
          <MeTextInput
            label="Video ID"
            value={videoId}
            onChange={(e) => setVideoId(e.target.value.trim())}
          />
          <MeTextInput
            label="Start (s)"
            type="number"
            value={segmentStartSec}
            onChange={(e) => setSegmentStartSec(Number(e.target.value))}
          />
          <MeTextInput
            label="End (s)"
            type="number"
            value={segmentEndSec}
            onChange={(e) => setSegmentEndSec(Number(e.target.value))}
          />
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <MeButton
            variant="learn"
            size="sm"
            onClick={() => {
              boundaryLockedRef.current = false;
              setBoundaryTriggered(false);
              playerRef.current?.seekTo(savedResumeSec, true);
              playerRef.current?.playVideo();
              appendLog(`Seek & resume from ${savedResumeSec}s`);
            }}
          >
            Resume @ {savedResumeSec}s
          </MeButton>
          <MeButton
            variant="secondary"
            size="sm"
            onClick={() => {
              setVideoId('M7lc1UVf-VE');
              setSegmentStartSec(5);
              setSegmentEndSec(20);
              setSavedResumeSec(5);
            }}
          >
            Official Demo Video
          </MeButton>
          <MeButton
            variant="ghost"
            size="sm"
            onClick={() => setVideoId('00000000000')}
          >
            Test Error Handling
          </MeButton>
        </div>

        <div
          style={{
            borderTop: '1px solid var(--border-hairline)',
            paddingTop: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <MeIcon name="youtube" size={14} color="var(--accent-learn)" />
            <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
              EVENT LOG (NO AD-HOOK API EXISTS IN IFRAME API)
            </span>
          </div>
          <div
            style={{
              height: 150,
              overflowY: 'auto',
              background: 'var(--surface-sunken)',
              border: '1px solid var(--border-hairline)',
              padding: '10px',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.72rem',
              lineHeight: 1.5,
              color: 'var(--ink-secondary)',
            }}
          >
            {eventLog.length === 0 ? 'Waiting for player events…' : eventLog.map((l, i) => <div key={i}>{l}</div>)}
          </div>
        </div>
      </div>
    </div>
  );
};
