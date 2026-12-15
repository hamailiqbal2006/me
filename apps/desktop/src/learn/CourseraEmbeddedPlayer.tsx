import React, { useEffect, useRef, useState } from 'react';
import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import { Webview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { isTauriRuntime } from './learningApi';

const PLAYER_LABEL = 'coursera-player';
// Stable Tauri WebView2 profile: Coursera cookies survive player remounts and app restarts.
const COURSERA_PROFILE_IDENTIFIER = [0x4d, 0x45, 0x2d, 0x43, 0x4f, 0x55, 0x52, 0x53, 0x45, 0x52, 0x41, 0x2d, 0x56, 0x31, 0x00, 0x01];

let playerQueue: Promise<void> = Promise.resolve();

function enqueuePlayerTask(task: () => Promise<void>): Promise<void> {
  const next = playerQueue.then(task, task);
  playerQueue = next.catch(() => undefined);
  return next;
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return 'The Coursera view could not be opened.';
}

export interface CourseraEmbeddedPlayerProps {
  readonly url: string;
  readonly lessonTitle?: string;
  readonly onBackToCurriculum?: () => void;
  readonly onOpenExternal: () => void;
}

export const CourseraEmbeddedPlayer: React.FC<CourseraEmbeddedPlayerProps> = ({
  url,
  lessonTitle,
  onBackToCurriculum,
  onOpenExternal,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'opening' | 'ready' | 'error' | 'browser'>('opening');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let child: Webview | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let frame = 0;

    const syncBounds = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const target = child;
        if (!target || disposed) return;

        const rect = host.getBoundingClientRect();
        const visible =
          rect.width > 1 &&
          rect.height > 1 &&
          rect.bottom > 0 &&
          rect.top < window.innerHeight &&
          rect.right > 0 &&
          rect.left < window.innerWidth;

        const position = visible
          ? new LogicalPosition(Math.round(rect.left), Math.round(rect.top))
          : new LogicalPosition(-10000, -10000);
        const size = visible
          ? new LogicalSize(Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)))
          : new LogicalSize(1, 1);

        void target
          .setPosition(position)
          .then(() => target.setSize(size))
          .catch((error: unknown) => {
            if (!disposed) {
              setErrorMessage(describeError(error));
              setStatus('error');
            }
          });
      });
    };

    const start = async () => {
      if (!isTauriRuntime()) {
        setStatus('browser');
        return;
      }

      try {
        await enqueuePlayerTask(async () => {
          const existing = await Webview.getByLabel(PLAYER_LABEL);
          if (existing) await existing.close();
          if (disposed) return;

          const rect = host.getBoundingClientRect();
          child = new Webview(getCurrentWindow(), PLAYER_LABEL, {
            url,
            profileIdentifier: [...COURSERA_PROFILE_IDENTIFIER],
            incognito: false,
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.max(1, Math.round(rect.width)),
            height: Math.max(1, Math.round(rect.height)),
          });

          const createdView = child;
          await new Promise<void>((resolve, reject) => {
            void createdView.once('tauri://created', () => resolve());
            void createdView.once('tauri://error', (event) => {
              reject(new Error(String(event.payload ?? 'Coursera webview could not be created.')));
            });
          });

          if (disposed) {
            await createdView.close();
            child = null;
            return;
          }

          setStatus('ready');
        });

        if (disposed || !child) return;

        resizeObserver = new ResizeObserver(syncBounds);
        resizeObserver.observe(host);
        window.addEventListener('resize', syncBounds);
        window.addEventListener('scroll', syncBounds, true);
        syncBounds();
      } catch (error) {
        if (!disposed) {
          setErrorMessage(describeError(error));
          setStatus('error');
        }
      }
    };

    void start();

    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('scroll', syncBounds, true);

      void enqueuePlayerTask(async () => {
        const existing = await Webview.getByLabel(PLAYER_LABEL);
        if (existing) await existing.close();
      }).catch(() => undefined);
    };
  }, [url]);

  const showFallback = status === 'browser' || status === 'error';

  return (
    <section className="me-coursera-player">
      <div className="me-coursera-player-heading">
        <div>
          <span className="me-coursera-player-eyebrow">COURSERA · LEARNING SESSION</span>
          <h2>{lessonTitle || 'Course workspace'}</h2>
        </div>
        <div className="me-coursera-player-actions">
          {onBackToCurriculum && (
            <MeButton variant="secondary" size="sm" onClick={onBackToCurriculum}>
              Curriculum
            </MeButton>
          )}
          <span className="me-coursera-player-status">
            <span className={status === 'ready' ? 'is-ready' : ''} />
            {status === 'ready' ? 'Browser ready' : status === 'opening' ? 'Opening' : 'Unavailable'}
          </span>
          <MeButton variant="secondary" size="sm" onClick={onOpenExternal}>
            Open external browser ↗
          </MeButton>
        </div>
      </div>

      <div className="me-coursera-player-frame">
        <div ref={hostRef} className="me-coursera-player-viewport">
          {status !== 'ready' && (
            <div className="me-coursera-player-placeholder">
              <div className="me-coursera-player-mark">C</div>
              <strong>
                {status === 'opening'
                  ? 'Opening Coursera…'
                  : status === 'browser'
                    ? 'Use the ME desktop app to study here'
                    : 'Coursera could not be opened here'}
              </strong>
              <span>
                {status === 'error'
                  ? errorMessage
                  : 'Sign in to Coursera in this window. Your course activity stays with Coursera.'}
              </span>
              {showFallback && (
                <MeButton variant="learn" size="sm" onClick={onOpenExternal}>
                  Continue in browser ↗
                </MeButton>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="me-coursera-player-footnote">
        Coursera handles playback and its own course progress. Sign in in this embedded view to keep the session available in ME; the external browser uses a separate session. ME never reads your password or session cookies.
      </div>
    </section>
  );
};
