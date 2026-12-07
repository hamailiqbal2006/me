import { useEffect, useState } from 'react';
import { LaunchSplashOverlay } from './components/shell/LaunchSplashOverlay';
import { WindowChromeStrip } from './components/shell/WindowChromeStrip';
import { MeMotionProvider } from './motion/MotionPrimitives';
import { DesignSystemPreview } from './preview/DesignSystemPreview';
import { TodayWorkspace } from './today/TodayWorkspace';

export function App() {
  const params = new URLSearchParams(window.location.search);
  const initialMode = params.get('view') === 'ds' ? 'ds' : 'today';
  const initialTheme = params.get('theme') === 'ivory' ? 'ivory' : 'carbon';
  const initialReduced = params.get('reduced') === '1';

  const [viewMode, setViewMode] = useState<'today' | 'ds'>(initialMode);
  const [theme, setTheme] = useState<'carbon' | 'ivory'>(initialTheme);
  const [reducedMotion, setReducedMotion] = useState(initialReduced);

  // Documented developer-only shortcut: Ctrl+Shift+D toggles Design System Preview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setViewMode((m) => (m === 'today' ? 'ds' : 'today'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  return (
    <MeMotionProvider forceReducedMotion={reducedMotion}>
      <WindowChromeStrip reducedMotion={reducedMotion} />
      <LaunchSplashOverlay reducedMotion={reducedMotion} />

      {viewMode === 'ds' ? (
        <div style={{ position: 'relative', paddingTop: 32 }}>
          <button
            type="button"
            onClick={() => setViewMode('today')}
            className="type-caption"
            style={{
              position: 'fixed',
              top: 46,
              right: 24,
              zIndex: 90,
              background: '#FF5934',
              color: '#111111',
              border: 'none',
              borderRadius: 'var(--radius-button)',
              padding: '8px 14px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ← Return to Today
          </button>
          <DesignSystemPreview />
        </div>
      ) : (
        <TodayWorkspace
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'carbon' ? 'ivory' : 'carbon'))}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={() => setReducedMotion((r) => !r)}
        />
      )}
    </MeMotionProvider>
  );
}

export default App;
