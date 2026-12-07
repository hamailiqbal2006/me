import { useState } from 'react';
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

  if (viewMode === 'ds') {
    return (
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          onClick={() => setViewMode('today')}
          className="type-timer"
          style={{
            position: 'fixed',
            top: 14,
            right: 24,
            zIndex: 90,
            background: '#FF5934',
            color: '#111111',
            border: '1px solid #111111',
            padding: '8px 14px',
            fontSize: '0.75rem',
            fontWeight: 800,
            letterSpacing: '0.06em',
            cursor: 'pointer',
          }}
        >
          ← BACK TO TODAY. PROTOTYPE
        </button>
        <DesignSystemPreview />
      </div>
    );
  }

  return (
    <TodayWorkspace
      theme={theme}
      onToggleTheme={() => setTheme((t) => (t === 'carbon' ? 'ivory' : 'carbon'))}
      reducedMotion={reducedMotion}
      onToggleReducedMotion={() => setReducedMotion((r) => !r)}
      onOpenDesignSystem={() => setViewMode('ds')}
    />
  );
}

export default App;
