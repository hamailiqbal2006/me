import { useEffect, useState } from 'react';
import { epochSecToLocalDate, epochSecToLocalTime } from '@me/learn';
import { getCourseraDailyGoal, listCourseraCourses, syncCourseraCompanion } from './learn/courseraApi';
import {
  GlobalNotificationProvider,
  useGlobalNotifications,
} from './components/notifications/GlobalNotificationContext';
import { FloatingNotificationRegion } from './components/notifications/NotificationSystem';
import {
  LaunchSplashOverlay,
  type StartupAnimationMode,
} from './components/shell/LaunchSplashOverlay';
import { WindowChromeStrip } from './components/shell/WindowChromeStrip';
import { MeMotionProvider } from './motion/MotionPrimitives';
import { DesignSystemPreview } from './preview/DesignSystemPreview';
import { TodayWorkspace } from './today/TodayWorkspace';

const STARTUP_STORAGE_KEY = 'me.startup.mode';

function resolveInitialStartupMode(): StartupAnimationMode {
  const params = new URLSearchParams(window.location.search);
  const query = params.get('startup');
  if (query === 'cinematic' || query === 'short' || query === 'disabled' || query === 'off') {
    return query === 'off' ? 'disabled' : query;
  }
  try {
    const stored = window.localStorage.getItem(STARTUP_STORAGE_KEY);
    if (stored === 'cinematic' || stored === 'short' || stored === 'disabled') {
      return stored;
    }
  } catch {
    // localStorage optional in restricted environments
  }
  return 'cinematic';
}

const AppNotificationHost: React.FC<{ reducedMotion: boolean }> = ({ reducedMotion }) => {
  const { activeFloating, dismissToast, pauseActiveTimer, resumeActiveTimer, pushNotification } =
    useGlobalNotifications();
  useEffect(() => {
    let stopped = false;
    let running = false;
    const check = async () => {
      if (stopped || running) return;
      running = true;
      try {
        await syncCourseraCompanion().catch(() => undefined);
        const courses = await listCourseraCourses();
        for (const course of courses) {
          if (stopped || course.status !== 'active') continue;
          const now = Date.now()/1000;
          const date = epochSecToLocalDate(now, course.timezoneId);
          const time = epochSecToLocalTime(now, course.timezoneId);
          const weekday = new Date(date+'T00:00:00Z').getUTCDay();
          if (date < course.startDateLocal || course.restDates?.includes(date) ||
              !course.selectedWeekdays.some(day => day === weekday)) continue;
          const goal = await getCourseraDailyGoal(course.id,date,course.timezoneId);
          if (stopped) return;
          const remaining = Math.max(0, Math.ceil((goal.goalSeconds-goal.studiedSeconds)/60));
          if (remaining > 0 && time < course.preferredTimeLocal) continue;
          const kind = remaining === 0 ? 'complete' : time >= '22:00' && course.preferredTimeLocal < '22:00' ? 'followup' : 'start';
          const key = 'me.coursera.daily.'+course.id+'.'+date+'.'+kind;
          if (window.localStorage.getItem(key)) continue;
          window.localStorage.setItem(key,'1');
          if (kind === 'complete') {
            pushNotification('success','Daily learning goal achieved',course.title,{dedupeKey:key});
          } else {
            pushNotification('learning_reminder',kind === 'followup' ? 'Check your daily learning goal' : 'Time to study',
              course.title+' · '+remaining+' min remaining based on recorded study time',{dedupeKey:key});
          }
        }
      } catch { /* retry on next check; no activity is inferred from a failure */ }
      finally { running = false; }
    };
    void check();
    const timer = window.setInterval(() => void check(),60_000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [pushNotification]);
  return (
    <FloatingNotificationRegion
      activeNotification={activeFloating}
      onDismiss={dismissToast}
      onPauseTimer={pauseActiveTimer}
      onResumeTimer={resumeActiveTimer}
      reducedMotion={reducedMotion}
    />
  );
};

export function App() {
  const params = new URLSearchParams(window.location.search);
  const initialMode = params.get('view') === 'ds' ? 'ds' : 'today';
  const initialTheme = params.get('theme') === 'ivory' ? 'ivory' : 'carbon';
  const initialReduced = params.get('reduced') === '1';

  const [viewMode, setViewMode] = useState<'today' | 'ds'>(initialMode);
  const [dsInitialSection, setDsInitialSection] = useState<string | undefined>(
    () => params.get('section') || undefined
  );
  const [theme, setTheme] = useState<'carbon' | 'ivory'>(initialTheme);
  const [reducedMotion, setReducedMotion] = useState(initialReduced);
  const [startupMode, setStartupMode] = useState<StartupAnimationMode>(resolveInitialStartupMode);
  const [startupPhase, setStartupPhase] = useState<'running' | 'exiting' | 'done'>(() =>
    resolveInitialStartupMode() === 'disabled' ? 'done' : 'running'
  );

  const handleChangeStartupMode = (next: StartupAnimationMode) => {
    setStartupMode(next);
    try {
      window.localStorage.setItem(STARTUP_STORAGE_KEY, next);
    } catch {
      // ignore persistence error
    }
  };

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
      <GlobalNotificationProvider>
      <WindowChromeStrip reducedMotion={reducedMotion} />
      <LaunchSplashOverlay
        mode={startupMode}
        theme={theme}
        reducedMotion={reducedMotion}
        appReady
        onPhaseChange={setStartupPhase}
      />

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
          <DesignSystemPreview initialSectionOverride={dsInitialSection} />
        </div>
      ) : (
        <TodayWorkspace
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'carbon' ? 'ivory' : 'carbon'))}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={() => setReducedMotion((r) => !r)}
          startupMode={startupMode}
          onChangeStartupMode={handleChangeStartupMode}
          startupPhase={startupPhase}
          onOpenCharacterLab={() => {
            setDsInitialSection('characters');
            setViewMode('ds');
          }}
        />
      )}
      {viewMode !== 'ds' && <AppNotificationHost reducedMotion={reducedMotion} />}
      </GlobalNotificationProvider>
    </MeMotionProvider>
  );
}

export default App;
