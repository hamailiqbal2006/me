import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  mockNotificationService,
  type MeNotificationItem,
  type MeNotificationVariant,
} from '../../services/mockNotificationService';
import {
  cancelFloatingToastsByPrefix,
  dismissFloatingToast,
  enqueueFloatingToast,
  INITIAL_TOAST_QUEUE,
  resolveToastDurationMs,
  type FloatingToastSpec,
  type ToastQueueState,
} from './notificationEngine';

export interface NotifyOptions {
  readonly dedupeKey?: string;
  readonly recordInCentre?: boolean;
  readonly centreTitle?: string;
  readonly centreDetail?: string;
  readonly priority?: 'urgent' | 'normal';
  readonly durationMs?: number;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly allowDuringFocus?: boolean;
}

interface GlobalNotificationContextValue {
  readonly activeFloating: FloatingToastSpec | null;
  readonly centreItems: MeNotificationItem[];
  readonly pushNotification: (
    variant: MeNotificationVariant,
    title: string,
    detail?: string,
    opts?: NotifyOptions
  ) => void;
  readonly dismissToast: (id: string) => void;
  readonly cancelNotificationsByPrefix: (prefix: string) => void;
  readonly pauseActiveTimer: () => void;
  readonly resumeActiveTimer: () => void;
  readonly markRead: (id: string) => void;
  readonly markAllRead: () => void;
  readonly dismissCentreItem: (id: string) => void;
  readonly clearRead: () => void;
  readonly setSuppressFloating: (suppress: boolean) => void;
}

const GlobalNotificationContext = createContext<GlobalNotificationContextValue | null>(null);

export const GlobalNotificationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [queueState, setQueueState] = useState<ToastQueueState>(INITIAL_TOAST_QUEUE);
  const [centreItems, setCentreItems] = useState<MeNotificationItem[]>(() =>
    mockNotificationService.listCentreItems()
  );
  const [suppressFloating, setSuppressFloating] = useState(false);

  const timerRef = useRef<number | null>(null);
  const activeTimerIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);
  const remainingMsRef = useRef<number>(0);
  const seqRef = useRef(0);

  const activeFloating = suppressFloating ? null : (queueState.queue[0] ?? null);

  const clearCurrentTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      if (activeTimerIdRef.current === id) {
        clearCurrentTimer();
        activeTimerIdRef.current = null;
        remainingMsRef.current = 0;
      }
      setQueueState((prev) => dismissFloatingToast(prev, id));
    },
    [clearCurrentTimer]
  );

  const startTimerFor = useCallback(
    (id: string, durationMs: number) => {
      clearCurrentTimer();
      activeTimerIdRef.current = id;
      remainingMsRef.current = durationMs;
      startedAtRef.current = Date.now();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        activeTimerIdRef.current = null;
        remainingMsRef.current = 0;
        setQueueState((prev) => dismissFloatingToast(prev, id));
      }, durationMs);
    },
    [clearCurrentTimer]
  );

  useEffect(() => {
    if (!activeFloating) {
      clearCurrentTimer();
      activeTimerIdRef.current = null;
      return;
    }
    if (activeTimerIdRef.current !== activeFloating.id) {
      startTimerFor(activeFloating.id, activeFloating.autoDismissMs);
    }
    return () => {
      // Timer cleanup handled safely on unmount or ID replacement
    };
  }, [activeFloating, clearCurrentTimer, startTimerFor]);

  useEffect(() => clearCurrentTimer, [clearCurrentTimer]);

  const pauseActiveTimer = useCallback(() => {
    if (!activeFloating || activeTimerIdRef.current !== activeFloating.id) return;
    if (timerRef.current === null) return;
    const elapsed = Math.max(0, Date.now() - startedAtRef.current);
    remainingMsRef.current = Math.max(600, remainingMsRef.current - elapsed);
    clearCurrentTimer();
  }, [activeFloating, clearCurrentTimer]);

  const resumeActiveTimer = useCallback(() => {
    if (!activeFloating || activeTimerIdRef.current !== activeFloating.id) return;
    if (timerRef.current !== null) return;
    const left = Math.max(600, remainingMsRef.current || activeFloating.autoDismissMs);
    startTimerFor(activeFloating.id, left);
  }, [activeFloating, startTimerFor]);

  const pushNotification = useCallback(
    (
      variant: MeNotificationVariant,
      title: string,
      detail?: string,
      opts?: NotifyOptions
    ) => {
      const dedupeKey = opts?.dedupeKey ?? `${variant}:${title}:${detail ?? ''}`;
      if (opts?.recordInCentre !== false) {
        mockNotificationService.addHistoryEntry({
          dedupeKey,
          variant,
          title: opts?.centreTitle ?? title,
          detail: opts?.centreDetail ?? detail,
          timestampLabel: 'Just now',
          group: 'today',
          persistent: true,
          actionLabel: opts?.actionLabel,
          isMockDemo: true,
        });
        setCentreItems(mockNotificationService.listCentreItems());
      }

      seqRef.current += 1;
      const spec: FloatingToastSpec = {
        id: `toast_${Date.now()}_${seqRef.current}`,
        dedupeKey,
        variant,
        title,
        detail,
        keepInInbox: opts?.recordInCentre !== false,
        autoDismissMs: resolveToastDurationMs(variant, opts?.durationMs),
        priority: opts?.priority ?? (variant === 'error' ? 'urgent' : 'normal'),
        actionLabel: opts?.actionLabel,
        onAction: opts?.onAction,
      };

      setQueueState((prev) => enqueueFloatingToast(prev, spec));
    },
    []
  );

  const cancelNotificationsByPrefix = useCallback((prefix: string) => {
    setQueueState((prev) => cancelFloatingToastsByPrefix(prev, prefix));
  }, []);

  const markRead = useCallback((id: string) => {
    setCentreItems(mockNotificationService.markRead(id));
  }, []);

  const markAllRead = useCallback(() => {
    setCentreItems(mockNotificationService.markAllRead());
  }, []);

  const dismissCentreItem = useCallback((id: string) => {
    setCentreItems(mockNotificationService.dismissItem(id));
  }, []);

  const clearRead = useCallback(() => {
    setCentreItems(mockNotificationService.clearRead());
  }, []);

  const value = useMemo<GlobalNotificationContextValue>(
    () => ({
      activeFloating,
      centreItems,
      pushNotification,
      dismissToast,
      cancelNotificationsByPrefix,
      pauseActiveTimer,
      resumeActiveTimer,
      markRead,
      markAllRead,
      dismissCentreItem,
      clearRead,
      setSuppressFloating,
    }),
    [
      activeFloating,
      centreItems,
      pushNotification,
      dismissToast,
      cancelNotificationsByPrefix,
      pauseActiveTimer,
      resumeActiveTimer,
      markRead,
      markAllRead,
      dismissCentreItem,
      clearRead,
    ]
  );

  return (
    <GlobalNotificationContext.Provider value={value}>
      {children}
    </GlobalNotificationContext.Provider>
  );
};

export function useGlobalNotifications(): GlobalNotificationContextValue {
  const ctx = useContext(GlobalNotificationContext);
  if (!ctx) {
    throw new Error('useGlobalNotifications must be used inside GlobalNotificationProvider');
  }
  return ctx;
}
