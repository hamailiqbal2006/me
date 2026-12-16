import React, { useCallback, useEffect, useRef, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { CourseraBrowserStateDto } from '@me/contracts';
import { MeButton } from '../components/primitives/BrandAndButtons';
import {
  closeCourseraWebview,
  getCourseraWebviewState,
  openOrNavigateCourseraWebview,
  setCourseraWebviewBounds,
} from './courseraApi';
import { isTauriRuntime, toUserFriendlyError } from './learningApi';

export interface CourseraEmbeddedPlayerProps {
  readonly url: string;
  readonly navigationNonce?: number;
  readonly lessonTitle?: string;
  readonly hidden?: boolean;
  readonly canSaveLessonLink?: boolean;
  readonly onCaptureLessonLink?: (detectedUrl: string | null) => void;
  readonly onBrowserStateChange?: (state: CourseraBrowserStateDto) => void;
  readonly onBackToCurriculum?: () => void;
  readonly onOpenExternal: (url?: string | null) => void;
}

export const CourseraEmbeddedPlayer: React.FC<CourseraEmbeddedPlayerProps> = ({
  url,
  navigationNonce = 0,
  lessonTitle,
  hidden = false,
  canSaveLessonLink = false,
  onCaptureLessonLink,
  onBrowserStateChange,
  onBackToCurriculum,
  onOpenExternal,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'opening' | 'ready' | 'fallback' | 'error' | 'browser'>('opening');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [browserState, setBrowserState] = useState<CourseraBrowserStateDto | null>(null);
  const lastNavUrlRef = useRef<string | null>(null);
  const lastNonceRef = useRef<number>(navigationNonce);
  const lastBoundsKeyRef = useRef<string>('');
  const statusRef = useRef(status);
  statusRef.current = status;
  const onBrowserStateChangeRef = useRef(onBrowserStateChange);
  onBrowserStateChangeRef.current = onBrowserStateChange;

  const measureBounds = useCallback(() => {
    const host = hostRef.current;
    if (!host || hidden || document.visibilityState !== 'visible') {
      return { x: -10000, y: -10000, width: 1, height: 1, visible: false };
    }
    const rect = host.getBoundingClientRect();
    const x = Math.max(0, Math.round(rect.left));
    const y = Math.max(0, Math.round(rect.top));
    const right = Math.min(window.innerWidth, Math.round(rect.right));
    const bottom = Math.min(window.innerHeight, Math.round(rect.bottom));
    const width = Math.max(0, right - x);
    const height = Math.max(0, bottom - y);
    const visible = width >= 40 && height >= 40;
    return visible
      ? { x, y, width, height, visible: true }
      : { x: -10000, y: -10000, width: 1, height: 1, visible: false };
  }, [hidden]);

  const applyBrowserState = useCallback((next: CourseraBrowserStateDto) => {
    setBrowserState((prev) => {
      if (
        prev &&
        prev.exists === next.exists &&
        prev.visible === next.visible &&
        prev.currentUrl === next.currentUrl &&
        prev.lastEventReason === next.lastEventReason &&
        prev.lastError === next.lastError &&
        prev.externalFallbackRecommended === next.externalFallbackRecommended
      ) {
        return prev;
      }
      return next;
    });
    onBrowserStateChangeRef.current?.(next);
    if (next.externalFallbackRecommended) {
      setErrorMessage(
        next.lastError ??
          'Embedded sign-in is blocked by your identity provider. Continue in your external browser.'
      );
      setStatus('fallback');
    } else if (next.lastError) {
      setErrorMessage(next.lastError);
    } else if (next.exists) {
      setErrorMessage(null);
      setStatus('ready');
    }
  }, []);

  // Manage persistent native WebView bounds & navigation WITHOUT tearing down on URL changes
  useEffect(() => {
    if (!isTauriRuntime()) {
      setStatus('browser');
      return;
    }

    let cancelled = false;
    const forceNavigate = lastNonceRef.current !== navigationNonce;
    const urlChanged = lastNavUrlRef.current !== url;
    lastNavUrlRef.current = url;
    lastNonceRef.current = navigationNonce;

    const syncNavigation = async () => {
      try {
        if (!hidden && (urlChanged || forceNavigate)) {
          hostRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }
        const bounds = measureBounds();
        const boundsKey = `${bounds.x}:${bounds.y}:${bounds.width}:${bounds.height}:${bounds.visible}`;
        if (urlChanged || forceNavigate) {
          lastBoundsKeyRef.current = boundsKey;
          if (statusRef.current === 'fallback') setStatus('opening');
          const snap = await openOrNavigateCourseraWebview(url, bounds, forceNavigate);
          if (!cancelled) applyBrowserState(snap);
        } else if (boundsKey !== lastBoundsKeyRef.current) {
          lastBoundsKeyRef.current = boundsKey;
          const snap = await setCourseraWebviewBounds(bounds);
          if (!cancelled && snap.exists) applyBrowserState(snap);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(toUserFriendlyError(err));
          setStatus('error');
        }
      }
    };

    void syncNavigation();
    return () => {
      cancelled = true;
    };
  }, [url, navigationNonce, hidden, measureBounds, applyBrowserState]);

  // Listen to live navigation / OAuth-interception events & handle resize / visibility / unmount cleanup
  useEffect(() => {
    if (!isTauriRuntime()) return;

    let disposed = false;
    let frame = 0;
    let unlisten: UnlistenFn | null = null;

    const pushBounds = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (disposed) return;
        const bounds = measureBounds();
        const key = `${bounds.x}:${bounds.y}:${bounds.width}:${bounds.height}:${bounds.visible}`;
        if (key === lastBoundsKeyRef.current) return;
        lastBoundsKeyRef.current = key;
        void setCourseraWebviewBounds(bounds).catch(() => undefined);
      });
    };

    void listen<CourseraBrowserStateDto>('coursera:browser-state', (event) => {
      if (disposed || !event.payload) return;
      applyBrowserState(event.payload);
      if (event.payload.externalFallbackRecommended) {
        void setCourseraWebviewBounds({ x: -10000, y: -10000, width: 1, height: 1, visible: false }).catch(
          () => undefined
        );
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    const host = hostRef.current;
    const resizeObserver = host ? new ResizeObserver(pushBounds) : null;
    if (host && resizeObserver) resizeObserver.observe(host);

    window.addEventListener('resize', pushBounds);
    window.addEventListener('scroll', pushBounds, true);
    document.addEventListener('visibilitychange', pushBounds);

    const pollId = window.setInterval(() => {
      if (disposed || hidden) return;
      void getCourseraWebviewState()
        .then((snap) => {
          if (!disposed && snap.exists) applyBrowserState(snap);
        })
        .catch(() => undefined);
    }, 2500);

    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', pushBounds);
      window.removeEventListener('scroll', pushBounds, true);
      document.removeEventListener('visibilitychange', pushBounds);
      window.clearInterval(pollId);
      unlisten?.();
      void closeCourseraWebview().catch(() => undefined);
    };
  }, [applyBrowserState, hidden, measureBounds]);

  const showFallback = status === 'browser' || status === 'error' || status === 'fallback';
  const capturedUrl = browserState?.currentUrl ?? null;

  return (
    <section
      className="me-coursera-player"
      data-testid="coursera-embedded-player"
      style={hidden ? { display: 'none' } : undefined}
    >
      <div className="me-coursera-player-heading">
        <div>
          <span className="me-coursera-player-eyebrow">COURSERA · PERSISTENT STUDY VIEW</span>
          <h2>{lessonTitle || 'Course workspace'}</h2>
        </div>
        <div className="me-coursera-player-actions">
          {canSaveLessonLink && onCaptureLessonLink && (
            <MeButton
              variant="secondary"
              size="sm"
              onClick={() => onCaptureLessonLink(capturedUrl)}
            >
              Save Lesson Link
            </MeButton>
          )}
          {onBackToCurriculum && (
            <MeButton variant="secondary" size="sm" onClick={onBackToCurriculum}>
              Curriculum
            </MeButton>
          )}
          <span className="me-coursera-player-status">
            <span className={status === 'ready' ? 'is-ready' : ''} />
            {status === 'ready'
              ? 'Browser ready'
              : status === 'opening'
                ? 'Opening'
                : status === 'fallback'
                  ? 'External browser needed'
                  : 'Unavailable'}
          </span>
          <MeButton variant="secondary" size="sm" onClick={() => onOpenExternal(capturedUrl ?? url)}>
            Open in Browser ↗
          </MeButton>
        </div>
      </div>

      <div className="me-coursera-player-frame">
        <div ref={hostRef} className="me-coursera-player-viewport">
          {(status !== 'ready' || hidden) && (
            <div className="me-coursera-player-placeholder">
              <div className="me-coursera-player-mark">C</div>
              <strong>
                {status === 'opening'
                  ? 'Opening Coursera…'
                  : status === 'fallback'
                    ? 'Continue sign-in in your external browser'
                    : status === 'browser'
                      ? 'External browser study mode'
                      : 'Coursera could not be opened here'}
              </strong>
              <span>
                {errorMessage ||
                  'Use your Coursera email and password inside ME, or continue in your external browser if you sign in with Google.'}
              </span>
              {showFallback && (
                <MeButton variant="learn" size="sm" onClick={() => onOpenExternal(capturedUrl ?? url)}>
                  Open in Browser ↗
                </MeButton>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="me-coursera-player-footnote">
        Persistent Coursera WebView2 profile ({browserState?.profileId ?? 'coursera_default'}) · Reused across lessons without losing session cookies.
        {capturedUrl ? ` · Current page: ${capturedUrl.replace(/^https:\/\/(www\.)?coursera\.org/, '')}` : ''}
      </div>
    </section>
  );
};
