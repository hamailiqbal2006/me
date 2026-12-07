import type { MeIconName } from '../icons/MeIcon';

export type MeNotificationVariant =
  | 'task_complete'
  | 'xp_earned'
  | 'learning_reminder'
  | 'focus_status'
  | 'success'
  | 'error'
  | 'warning'
  | 'recovery'
  | 'achievement'
  | 'general';

export interface MeNotificationItem {
  id: string;
  dedupeKey: string;
  variant: MeNotificationVariant;
  title: string;
  detail?: string;
  timestampLabel: string;
  read: boolean;
  dismissed: boolean;
  persistent: boolean;
  actionLabel?: string;
  isMockDemo?: boolean;
}

export const NOTIFICATION_VARIANT_META: Record<
  MeNotificationVariant,
  { icon: MeIconName; accent: string; badgeBg: string; badgeInk: string; persistentDefault: boolean }
> = {
  task_complete: {
    icon: 'complete',
    accent: 'var(--me-mineral)',
    badgeBg: 'rgba(111, 157, 131, 0.18)',
    badgeInk: 'var(--accent-complete)',
    persistentDefault: false,
  },
  xp_earned: {
    icon: 'xp',
    accent: '#8BC4A3',
    badgeBg: 'rgba(111, 157, 131, 0.2)',
    badgeInk: 'var(--accent-complete)',
    persistentDefault: false,
  },
  learning_reminder: {
    icon: 'learn',
    accent: 'var(--me-cobalt)',
    badgeBg: 'rgba(66, 99, 235, 0.2)',
    badgeInk: 'var(--accent-learn)',
    persistentDefault: true,
  },
  focus_status: {
    icon: 'focus',
    accent: 'var(--me-vermilion)',
    badgeBg: 'rgba(255, 89, 52, 0.18)',
    badgeInk: 'var(--accent-action)',
    persistentDefault: false,
  },
  success: {
    icon: 'complete',
    accent: 'var(--me-mineral)',
    badgeBg: 'rgba(111, 157, 131, 0.2)',
    badgeInk: 'var(--accent-complete)',
    persistentDefault: false,
  },
  error: {
    icon: 'alert',
    accent: 'var(--me-vermilion)',
    badgeBg: 'rgba(255, 89, 52, 0.2)',
    badgeInk: 'var(--accent-action)',
    persistentDefault: true,
  },
  warning: {
    icon: 'alert',
    accent: 'var(--me-vermilion)',
    badgeBg: 'rgba(255, 89, 52, 0.16)',
    badgeInk: 'var(--accent-action)',
    persistentDefault: true,
  },
  recovery: {
    icon: 'recover',
    accent: 'var(--me-mineral)',
    badgeBg: 'rgba(111, 157, 131, 0.18)',
    badgeInk: 'var(--accent-complete)',
    persistentDefault: true,
  },
  achievement: {
    icon: 'hallOfFame',
    accent: 'var(--me-champagne)',
    badgeBg: 'rgba(217, 189, 134, 0.2)',
    badgeInk: 'var(--accent-prestige)',
    persistentDefault: false,
  },
  general: {
    icon: 'notifications',
    accent: 'var(--ink-secondary)',
    badgeBg: 'var(--surface-interactive)',
    badgeInk: 'var(--ink-secondary)',
    persistentDefault: false,
  },
};

const SEED_NOTIFICATIONS: MeNotificationItem[] = [
  {
    id: 'notif-demo-1',
    dedupeKey: 'demo-learn-1700',
    variant: 'learning_reminder',
    title: 'Time to learn.',
    detail: 'LLM Fundamentals · 17:00',
    timestampLabel: '10m',
    read: false,
    dismissed: false,
    persistent: true,
    isMockDemo: true,
  },
  {
    id: 'notif-demo-2',
    dedupeKey: 'demo-recovery-1',
    variant: 'recovery',
    title: 'Schedule adjusted.',
    detail: 'Recovery plan ready',
    timestampLabel: '2h',
    read: false,
    dismissed: false,
    persistent: true,
    isMockDemo: true,
  },
  {
    id: 'notif-demo-3',
    dedupeKey: 'demo-xp-morning',
    variant: 'xp_earned',
    title: '+70 XP',
    detail: 'Morning commitments completed',
    timestampLabel: '5h',
    read: true,
    dismissed: false,
    persistent: false,
    isMockDemo: true,
  },
];

export class MockNotificationService {
  private items: MeNotificationItem[] = structuredClone(SEED_NOTIFICATIONS);

  listCentreItems(): MeNotificationItem[] {
    return this.items.filter((i) => !i.dismissed);
  }

  addHistoryEntry(item: Omit<MeNotificationItem, 'id' | 'read' | 'dismissed'>): MeNotificationItem {
    const entry: MeNotificationItem = {
      ...item,
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      read: false,
      dismissed: false,
    };
    const existing = this.items.find((i) => !i.dismissed && !i.read && i.dedupeKey === entry.dedupeKey);
    if (existing) return existing;
    this.items = [entry, ...this.items].slice(0, 24);
    return entry;
  }

  markRead(id: string): MeNotificationItem[] {
    this.items = this.items.map((i) => (i.id === id ? { ...i, read: true } : i));
    return this.listCentreItems();
  }

  markAllRead(): MeNotificationItem[] {
    this.items = this.items.map((i) => ({ ...i, read: true }));
    return this.listCentreItems();
  }

  dismissItem(id: string): MeNotificationItem[] {
    this.items = this.items.map((i) => (i.id === id ? { ...i, dismissed: true, read: true } : i));
    return this.listCentreItems();
  }

  clearRead(): MeNotificationItem[] {
    this.items = this.items.map((i) => (i.read ? { ...i, dismissed: true } : i));
    return this.listCentreItems();
  }

  clearDismissedAndAll(): MeNotificationItem[] {
    this.items = this.items.map((i) => ({ ...i, dismissed: true, read: true }));
    return [];
  }
}

export const mockNotificationService = new MockNotificationService();
