import type { MeIconName } from '../icons/MeIcon';

export type MeNotificationVariant =
  | 'task_complete'
  | 'xp_earned'
  | 'learning_reminder'
  | 'focus_status'
  | 'success'
  | 'error'
  | 'warning'
  | 'recovery';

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
  { icon: MeIconName; accent: string; persistentDefault: boolean }
> = {
  task_complete: { icon: 'complete', accent: 'var(--me-mineral)', persistentDefault: false },
  xp_earned: { icon: 'xp', accent: '#8BC4A3', persistentDefault: false },
  learning_reminder: { icon: 'learn', accent: 'var(--me-cobalt)', persistentDefault: true },
  focus_status: { icon: 'focus', accent: 'var(--me-vermilion)', persistentDefault: false },
  success: { icon: 'complete', accent: 'var(--me-mineral)', persistentDefault: false },
  error: { icon: 'alert', accent: 'var(--me-vermilion)', persistentDefault: true },
  warning: { icon: 'alert', accent: 'var(--me-champagne)', persistentDefault: true },
  recovery: { icon: 'recover', accent: 'var(--me-mineral)', persistentDefault: true },
};

const SEED_NOTIFICATIONS: MeNotificationItem[] = [
  {
    id: 'notif-demo-1',
    dedupeKey: 'demo-learn-1700',
    variant: 'learning_reminder',
    title: 'LLM Fundamentals starts at 17:00',
    detail: 'Session 04 of 12 · 10 min lead (Demo)',
    timestampLabel: '16:50',
    read: false,
    dismissed: false,
    persistent: true,
    actionLabel: 'Open',
    isMockDemo: true,
  },
  {
    id: 'notif-demo-2',
    dedupeKey: 'demo-recovery-1',
    variant: 'recovery',
    title: 'Adaptive recovery ready',
    detail: '1 deferred block balanced into tomorrow (Demo)',
    timestampLabel: '14:10',
    read: false,
    dismissed: false,
    persistent: true,
    actionLabel: 'Review',
    isMockDemo: true,
  },
  {
    id: 'notif-demo-3',
    dedupeKey: 'demo-xp-morning',
    variant: 'xp_earned',
    title: 'Morning commitments verified',
    detail: '+70 XP added to provisional ledger (Demo)',
    timestampLabel: '11:35',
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
    // Suppress duplicate entry with same dedupeKey if already unread
    const existing = this.items.find((i) => !i.dismissed && !i.read && i.dedupeKey === entry.dedupeKey);
    if (existing) return existing;
    this.items = [entry, ...this.items].slice(0, 20);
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

  clearDismissedAndAll(): MeNotificationItem[] {
    this.items = this.items.map((i) => ({ ...i, dismissed: true, read: true }));
    return [];
  }
}

export const mockNotificationService = new MockNotificationService();
