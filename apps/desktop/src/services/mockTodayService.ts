import type {
  CalendarEvent,
  CreateTaskInput,
  IChronosService,
  LevelState,
  LocalDateString,
  PrayerRecord,
  PrayerStatus,
  ProtectedReason,
  ServiceResult,
  Task,
  TodayTimelineDto,
  UtcIsoString,
  UuidV7,
} from '@me/contracts';

const DEVICE_ID = '0193f8a0-0001-7000-8000-000000000001';
const TODAY_DATE: LocalDateString = '2026-12-07';

const SEED_TASKS: Task[] = [
  {
    id: '0193f8a0-1001-7000-8000-000000000001',
    title: 'Systems architecture brief',
    status: 'completed',
    priority: 'p1',
    estimatedMinutes: 35,
    actualMinutes: 32,
    protectedReason: 'none',
    xpEligible: true,
    completedAtUtc: '2026-12-07T04:40:00Z',
    version: 1,
    hlcTimestamp: '2026-12-07T04:40:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-1002-7000-8000-000000000002',
    title: 'Review lecture notes',
    status: 'completed',
    priority: 'p2',
    estimatedMinutes: 15,
    actualMinutes: 14,
    protectedReason: 'none',
    xpEligible: true,
    completedAtUtc: '2026-12-07T06:30:00Z',
    version: 1,
    hlcTimestamp: '2026-12-07T06:30:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-1003-7000-8000-000000000003',
    title: 'Contract audit and verification',
    status: 'scheduled',
    priority: 'p1',
    estimatedMinutes: 45,
    protectedReason: 'none',
    xpEligible: true,
    version: 1,
    hlcTimestamp: '2026-12-07T09:00:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-1004-7000-8000-000000000004',
    title: 'LLM Fundamentals — Session 04',
    status: 'in_progress',
    priority: 'p1',
    estimatedMinutes: 20,
    protectedReason: 'none',
    xpEligible: true,
    version: 1,
    hlcTimestamp: '2026-12-07T12:00:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-1005-7000-8000-000000000005',
    title: 'Evening reading: Chapter 7',
    status: 'scheduled',
    priority: 'p2',
    estimatedMinutes: 30,
    protectedReason: 'none',
    xpEligible: true,
    version: 1,
    hlcTimestamp: '2026-12-07T15:30:00Z#001',
    originDeviceId: DEVICE_ID,
  },
];

const SEED_EVENTS: CalendarEvent[] = [
  {
    id: '0193f8a0-2001-7000-8000-000000000001',
    title: 'Systems architecture brief',
    sourceType: 'task_block',
    sourceRefId: SEED_TASKS[0].id,
    startUtc: '2026-12-07T04:00:00Z',
    endUtc: '2026-12-07T04:35:00Z',
    timezoneId: 'Asia/Karachi',
    localDate: TODAY_DATE,
    isHardBlock: false,
    status: 'completed',
    version: 1,
    hlcTimestamp: '2026-12-07T04:00:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-2002-7000-8000-000000000002',
    title: 'Review lecture notes',
    sourceType: 'study_session',
    sourceRefId: SEED_TASKS[1].id,
    startUtc: '2026-12-07T06:30:00Z',
    endUtc: '2026-12-07T06:45:00Z',
    timezoneId: 'Asia/Karachi',
    localDate: TODAY_DATE,
    isHardBlock: false,
    status: 'completed',
    version: 1,
    hlcTimestamp: '2026-12-07T06:30:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-2003-7000-8000-000000000003',
    title: 'Contract audit and verification',
    sourceType: 'task_block',
    sourceRefId: SEED_TASKS[2].id,
    startUtc: '2026-12-07T09:00:00Z',
    endUtc: '2026-12-07T09:45:00Z',
    timezoneId: 'Asia/Karachi',
    localDate: TODAY_DATE,
    isHardBlock: true,
    status: 'planned',
    version: 1,
    hlcTimestamp: '2026-12-07T09:00:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-2004-7000-8000-000000000004',
    title: 'LLM Fundamentals — Session 04',
    sourceType: 'study_session',
    sourceRefId: SEED_TASKS[3].id,
    startUtc: '2026-12-07T12:00:00Z',
    endUtc: '2026-12-07T12:20:00Z',
    timezoneId: 'Asia/Karachi',
    localDate: TODAY_DATE,
    isHardBlock: true,
    status: 'active',
    version: 1,
    hlcTimestamp: '2026-12-07T12:00:00Z#001',
    originDeviceId: DEVICE_ID,
  },
  {
    id: '0193f8a0-2005-7000-8000-000000000005',
    title: 'Evening reading: Chapter 7',
    sourceType: 'task_block',
    sourceRefId: SEED_TASKS[4].id,
    startUtc: '2026-12-07T15:30:00Z',
    endUtc: '2026-12-07T16:00:00Z',
    timezoneId: 'Asia/Karachi',
    localDate: TODAY_DATE,
    isHardBlock: false,
    status: 'planned',
    version: 1,
    hlcTimestamp: '2026-12-07T15:30:00Z#001',
    originDeviceId: DEVICE_ID,
  },
];

const SEED_PRAYERS: PrayerRecord[] = [
  {
    id: '0193f8a0-3001-7000-8000-000000000001',
    localDate: TODAY_DATE,
    prayerName: 'fajr',
    calculatedTimeUtc: '2026-12-07T00:34:00Z',
    status: 'prayed_on_time',
    loggedAtUtc: '2026-12-07T00:48:00Z',
    calculationMethod: 'Karachi',
    madhhab: 'Hanafi',
    latitudeRounded: 31.52,
    longitudeRounded: 74.36,
    version: 1,
    hlcTimestamp: '2026-12-07T00:48:00Z#001',
  },
  {
    id: '0193f8a0-3002-7000-8000-000000000002',
    localDate: TODAY_DATE,
    prayerName: 'dhuhr',
    calculatedTimeUtc: '2026-12-07T07:05:00Z',
    status: 'prayed_on_time',
    loggedAtUtc: '2026-12-07T07:22:00Z',
    calculationMethod: 'Karachi',
    madhhab: 'Hanafi',
    latitudeRounded: 31.52,
    longitudeRounded: 74.36,
    version: 1,
    hlcTimestamp: '2026-12-07T07:22:00Z#001',
  },
  {
    id: '0193f8a0-3003-7000-8000-000000000003',
    localDate: TODAY_DATE,
    prayerName: 'asr',
    calculatedTimeUtc: '2026-12-07T10:42:00Z',
    status: 'upcoming',
    calculationMethod: 'Karachi',
    madhhab: 'Hanafi',
    latitudeRounded: 31.52,
    longitudeRounded: 74.36,
    version: 1,
    hlcTimestamp: '2026-12-07T00:00:00Z#001',
  },
];

export interface TodayLearningFeatureDto {
  courseTitle: string;
  upNextTimeLabel: string;
  sessionProgressLabel: string;
  remainingLabel: string;
  progressPercent: number;
  resumePositionLabel: string;
  notesAnchoredCount: number;
}

export class MockTodayService implements IChronosService {
  private tasks: Task[] = structuredClone(SEED_TASKS);
  private events: CalendarEvent[] = structuredClone(SEED_EVENTS);
  private prayers: PrayerRecord[] = structuredClone(SEED_PRAYERS);
  private levelState: LevelState = {
    currentLevel: 7,
    totalNetXp: 1420,
    xpIntoCurrentLevel: 220,
    xpRequiredForNextLevel: 400,
    highestLevelReached: 7,
    lastRecomputedAtUtc: '2026-12-07T08:15:00Z',
  };
  private processedKeys = new Set<string>();

  async getTodayTimeline(localDate: LocalDateString): Promise<ServiceResult<TodayTimelineDto>> {
    return {
      ok: true,
      data: {
        localDate,
        events: [...this.events],
        tasks: [...this.tasks],
        prayers: [...this.prayers],
      },
    };
  }

  async createTask(
    input: CreateTaskInput,
    idempotencyKey: string
  ): Promise<ServiceResult<Task>> {
    const trimmed = input.title.trim();
    if (!trimmed) {
      return {
        ok: false,
        error: { code: 'VALIDATION_TITLE', message: 'Commitment title required.', recoverable: true },
      };
    }

    const nowUtc = new Date().toISOString();
    const id = `0193f8a0-${Math.floor(1000 + Math.random() * 8999)}-7000-8000-000000000009`;
    const task: Task = {
      id,
      title: trimmed,
      notes: input.notes,
      status: 'scheduled',
      priority: input.priority,
      estimatedMinutes: Math.max(5, input.estimatedMinutes),
      dueAtUtc: input.dueAtUtc,
      protectedReason: 'none',
      xpEligible: true,
      version: 1,
      hlcTimestamp: `${nowUtc}#${idempotencyKey.slice(0, 4)}`,
      originDeviceId: DEVICE_ID,
    };

    const startUtc = new Date(Date.now() + 3600_000).toISOString();
    const endUtc = new Date(Date.now() + (3600 + task.estimatedMinutes * 60) * 1000).toISOString();
    const event: CalendarEvent = {
      id: `0193f8a0-e-${Date.now()}`,
      title: task.title,
      sourceType: 'task_block',
      sourceRefId: task.id,
      startUtc,
      endUtc,
      timezoneId: 'Asia/Karachi',
      localDate: TODAY_DATE,
      isHardBlock: false,
      status: 'planned',
      version: 1,
      hlcTimestamp: task.hlcTimestamp,
      originDeviceId: DEVICE_ID,
    };

    this.tasks = [...this.tasks, task];
    this.events = [...this.events, event];
    return { ok: true, data: task };
  }

  async rescheduleTask(
    taskId: UuidV7,
    _newStartUtc: UtcIsoString,
    reason: ProtectedReason
  ): Promise<ServiceResult<Task>> {
    const idx = this.tasks.findIndex((t) => t.id === taskId);
    if (idx < 0) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Task not found.', recoverable: true },
      };
    }
    const updated: Task = {
      ...this.tasks[idx],
      status: 'rescheduled',
      protectedReason: reason,
      version: this.tasks[idx].version + 1,
    };
    this.tasks[idx] = updated;
    return { ok: true, data: updated };
  }

  async completeTask(
    taskId: UuidV7,
    actualMinutes: number,
    idempotencyKey: string
  ): Promise<ServiceResult<Task>> {
    const idx = this.tasks.findIndex((t) => t.id === taskId);
    if (idx < 0) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Task not found.', recoverable: true },
      };
    }

    const current = this.tasks[idx];
    const nextDone = current.status !== 'completed';
    const updated: Task = {
      ...current,
      status: nextDone ? 'completed' : 'scheduled',
      actualMinutes: nextDone ? actualMinutes : undefined,
      completedAtUtc: nextDone ? new Date().toISOString() : undefined,
      version: current.version + 1,
    };
    this.tasks[idx] = updated;

    if (nextDone && !this.processedKeys.has(idempotencyKey)) {
      this.processedKeys.add(idempotencyKey);
      const nextTotal = this.levelState.totalNetXp + 35;
      let nextInto = this.levelState.xpIntoCurrentLevel + 35;
      let nextLevel = this.levelState.currentLevel;
      const req = this.levelState.xpRequiredForNextLevel;
      if (nextInto >= req) {
        nextInto -= req;
        nextLevel += 1;
      }
      this.levelState = {
        ...this.levelState,
        currentLevel: nextLevel,
        highestLevelReached: Math.max(this.levelState.highestLevelReached, nextLevel),
        totalNetXp: nextTotal,
        xpIntoCurrentLevel: nextInto,
      };
    }

    return { ok: true, data: updated };
  }

  async detectConflicts(
    _startUtc: UtcIsoString,
    _endUtc: UtcIsoString
  ): Promise<ServiceResult<CalendarEvent[]>> {
    return { ok: true, data: [] };
  }

  getLevelSnapshot(): LevelState {
    return { ...this.levelState };
  }

  awardLearningSessionXp(
    eventId: string,
    eligibleMinutes: number
  ): { levelState: LevelState; deltaXp: number } {
    if (this.processedKeys.has(eventId)) {
      return { levelState: { ...this.levelState }, deltaXp: 0 };
    }
    this.processedKeys.add(eventId);
    const boundedDelta = Math.max(0, Math.min(120, Math.floor(eligibleMinutes)));
    if (boundedDelta === 0) {
      return { levelState: { ...this.levelState }, deltaXp: 0 };
    }
    const nextTotal = this.levelState.totalNetXp + boundedDelta;
    let nextInto = this.levelState.xpIntoCurrentLevel + boundedDelta;
    let nextLevel = this.levelState.currentLevel;
    const req = this.levelState.xpRequiredForNextLevel;
    if (nextInto >= req) {
      nextInto -= req;
      nextLevel += 1;
    }
    this.levelState = {
      ...this.levelState,
      currentLevel: nextLevel,
      highestLevelReached: Math.max(this.levelState.highestLevelReached, nextLevel),
      totalNetXp: nextTotal,
      xpIntoCurrentLevel: nextInto,
    };
    return { levelState: { ...this.levelState }, deltaXp: boundedDelta };
  }

  awardExamAssessmentXp(
    eventId: string,
    scorePercent: number,
    passed = scorePercent >= 70
  ): { levelState: LevelState; deltaXp: number } {
    if (!passed || this.processedKeys.has(eventId)) {
      return { levelState: { ...this.levelState }, deltaXp: 0 };
    }
    this.processedKeys.add(eventId);
    const earned = scorePercent >= 90 ? 30 : 20;
    const nextTotal = this.levelState.totalNetXp + earned;
    let nextInto = this.levelState.xpIntoCurrentLevel + earned;
    let nextLevel = this.levelState.currentLevel;
    const req = this.levelState.xpRequiredForNextLevel;
    if (nextInto >= req) {
      nextInto -= req;
      nextLevel += 1;
    }
    this.levelState = {
      ...this.levelState,
      currentLevel: nextLevel,
      highestLevelReached: Math.max(this.levelState.highestLevelReached, nextLevel),
      totalNetXp: nextTotal,
      xpIntoCurrentLevel: nextInto,
    };
    return { levelState: { ...this.levelState }, deltaXp: earned };
  }

  togglePrayerStatus(prayerId: UuidV7): PrayerRecord[] {
    this.prayers = this.prayers.map((p) => {
      if (p.id !== prayerId) return p;
      const next: PrayerStatus = p.status === 'prayed_on_time' ? 'upcoming' : 'prayed_on_time';
      return { ...p, status: next };
    });
    return [...this.prayers];
  }

  getFeaturedLearningSession(): TodayLearningFeatureDto {
    return {
      courseTitle: 'LLM Fundamentals.',
      upNextTimeLabel: 'Up next · 17:00',
      sessionProgressLabel: 'Session 04 of 12',
      remainingLabel: '20 min remaining',
      progressPercent: 33,
      resumePositionLabel: '14:20',
      notesAnchoredCount: 3,
    };
  }
}

export const mockTodayService = new MockTodayService();
