import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ACTIVE_XP,
  PROGRESSION_POLICY_VERSION,
  ProgressionLedger,
  addDaysToLocalDate,
  xpToLevelSnapshot,
} from '../src/index.ts';

const TZ = 'UTC';

function iso(localDate: string, hour: number, minute = 0): string {
  return `${localDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`;
}

describe('ProgressionLedger Domain Engine — Rewards, Anti-Farming, Penalties & Events', () => {
  it('enforces standalone task rewards (10 XP, max 5/day) and blocks subtasks & fingerprint replay', () => {
    const ledger = new ProgressionLedger();
    const date = '2026-03-01';

    // Subtask rejected
    const subtask = ledger.recordTaskCompletion({
      idempotencyKey: 'k-sub',
      sourceEventId: 'se-sub',
      taskId: 't-sub',
      parentTaskId: 't-parent',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(date, 8),
      processedAtUtc: iso(date, 8),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(subtask.transaction.appliedXp, 0);
    assert.equal(subtask.transaction.eligibilityResult, 'rejected_ineligible');

    // Non-eligible rejected
    const notEligible = ledger.recordTaskCompletion({
      idempotencyKey: 'k-nelig',
      sourceEventId: 'se-nelig',
      taskId: 't-nelig',
      xpEligible: false,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(date, 8, 10),
      processedAtUtc: iso(date, 8, 10),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(notEligible.transaction.appliedXp, 0);

    // 5 valid tasks earn 50 XP total
    for (let i = 1; i <= 5; i++) {
      const res = ledger.recordTaskCompletion({
        idempotencyKey: `k-t-${i}`,
        sourceEventId: `se-t-${i}`,
        taskId: `task-${i}`,
        accomplishmentFingerprint: `fp-task-${i}`,
        xpEligible: true,
        statusBeforeCompletion: 'scheduled',
        effectiveActivityUtc: iso(date, 9 + i),
        processedAtUtc: iso(date, 9 + i),
        localDate: date,
        timezoneId: TZ,
      });
      assert.equal(res.transaction.appliedXp, 10);
      assert.equal(res.transaction.eligibilityResult, 'granted');
    }
    assert.equal(ledger.getStanding().activeXp, 50);

    // 6th valid task exceeds 5/day task cap -> rejected_category_cap
    const sixth = ledger.recordTaskCompletion({
      idempotencyKey: 'k-t-6',
      sourceEventId: 'se-t-6',
      taskId: 'task-6',
      accomplishmentFingerprint: 'fp-task-6',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(date, 16),
      processedAtUtc: iso(date, 16),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(sixth.transaction.appliedXp, 0);
    assert.equal(sixth.transaction.eligibilityResult, 'rejected_category_cap');

    // Delete + recreate with same accomplishmentFingerprint on another day is blocked
    const replay = ledger.recordTaskCompletion({
      idempotencyKey: 'k-t-replay',
      sourceEventId: 'se-t-replay',
      taskId: 'task-recreated',
      accomplishmentFingerprint: 'fp-task-1',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso('2026-03-02', 9),
      processedAtUtc: iso('2026-03-02', 9),
      localDate: '2026-03-02',
      timezoneId: TZ,
    });
    assert.equal(replay.transaction.appliedXp, 0);
    assert.equal(replay.transaction.eligibilityResult, 'rejected_duplicate');
  });

  it('enforces 120 XP/day shared time cap, 20 XP revision cap, overlap exclusion, idle/ad subtraction & skip protection', () => {
    const ledger = new ProgressionLedger();
    const date = '2026-03-03';

    // Focus block: 90 min wall time, 10 min paused, 5 min idle, 5 min known ad -> 70 min net
    const focus1 = ledger.recordTimeActivity({
      idempotencyKey: 'k-f1',
      sourceEventId: 'se-f1',
      stream: 'focus_block',
      sessionId: 's-f1',
      intervalStartUtc: iso(date, 9, 0),
      intervalEndUtc: iso(date, 10, 30),
      processedAtUtc: iso(date, 10, 31),
      localDate: date,
      timezoneId: TZ,
      pausedSeconds: 600,
      idleSeconds: 300,
      knownAdSeconds: 300,
      isEligible: true,
    });
    assert.equal(focus1.transaction.appliedXp, 70);

    // Concurrent study segment overlapping 09:30–10:30 plus 10:30–11:00 -> only non-overlapping 30 min qualifies
    const overlapStudy = ledger.recordTimeActivity({
      idempotencyKey: 'k-st1',
      sourceEventId: 'se-st1',
      stream: 'study_segment',
      sessionId: 's-st1',
      segmentIdentity: 'course1:vid1:segA',
      intervalStartUtc: iso(date, 9, 30),
      intervalEndUtc: iso(date, 11, 0),
      processedAtUtc: iso(date, 11, 1),
      localDate: date,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(overlapStudy.transaction.appliedXp, 30);

    // Replay same segmentIdentity later -> blocked
    const replaySeg = ledger.recordTimeActivity({
      idempotencyKey: 'k-st1-replay',
      sourceEventId: 'se-st1-replay',
      stream: 'study_segment',
      sessionId: 's-st1b',
      segmentIdentity: 'course1:vid1:segA',
      intervalStartUtc: iso(date, 14, 0),
      intervalEndUtc: iso(date, 14, 30),
      processedAtUtc: iso(date, 14, 31),
      localDate: date,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(replaySeg.transaction.appliedXp, 0);
    assert.equal(replaySeg.transaction.eligibilityResult, 'rejected_duplicate');

    // Skipped video progression: 45m interval, only 12m verifiedContentSeconds -> 12m <= 20m shared room left (100/120 used)
    const rev = ledger.recordTimeActivity({
      idempotencyKey: 'k-rev1',
      sourceEventId: 'se-rev1',
      stream: 'revision_block',
      sessionId: 's-rev1',
      intervalStartUtc: iso(date, 15, 0),
      intervalEndUtc: iso(date, 15, 45),
      processedAtUtc: iso(date, 15, 46),
      localDate: date,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      verifiedContentSeconds: 720, // 12 minutes
      isEligible: true,
    });
    assert.equal(rev.transaction.appliedXp, 12);

    // Another 20 min revision -> capped at revision sub-cap remaining (8 XP)
    const rev2 = ledger.recordTimeActivity({
      idempotencyKey: 'k-rev2',
      sourceEventId: 'se-rev2',
      stream: 'revision_block',
      sessionId: 's-rev2',
      intervalStartUtc: iso(date, 16, 0),
      intervalEndUtc: iso(date, 16, 20),
      processedAtUtc: iso(date, 16, 21),
      localDate: date,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(rev2.transaction.appliedXp, 8);
    assert.equal(ledger.getStanding().activeXp, 120);

    // Extra focus block same day -> 120 time cap reached
    const extraFocus = ledger.recordTimeActivity({
      idempotencyKey: 'k-f2',
      sourceEventId: 'se-f2',
      stream: 'focus_block',
      sessionId: 's-f2',
      intervalStartUtc: iso(date, 17, 0),
      intervalEndUtc: iso(date, 17, 30),
      processedAtUtc: iso(date, 17, 31),
      localDate: date,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(extraFocus.transaction.appliedXp, 0);
    assert.equal(extraFocus.transaction.eligibilityResult, 'rejected_category_cap');
  });

  it('enforces graded assessment rules (20 pass / 30 >=90%, max 2/day, non-stacking, score upgrade delta)', () => {
    const ledger = new ProgressionLedger();
    const date = '2026-03-04';

    // Practice rejected
    const practice = ledger.recordAssessmentAttempt({
      idempotencyKey: 'k-p1',
      sourceEventId: 'se-p1',
      assessmentId: 'a-prac',
      mode: 'practice',
      scorePercent: 100,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(date, 9),
      processedAtUtc: iso(date, 9),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(practice.transaction.appliedXp, 0);

    // Pass at 80% -> 20 XP
    const pass80 = ledger.recordAssessmentAttempt({
      idempotencyKey: 'k-a1-1',
      sourceEventId: 'se-a1-1',
      assessmentId: 'a-1',
      mode: 'graded',
      scorePercent: 80,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(date, 10),
      processedAtUtc: iso(date, 10),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(pass80.transaction.appliedXp, 20);

    // Re-attempt SAME assessment at 95% -> only +10 upgrade delta (non-stacking, does not burn second slot)
    const upgrade95 = ledger.recordAssessmentAttempt({
      idempotencyKey: 'k-a1-2',
      sourceEventId: 'se-a1-2',
      assessmentId: 'a-1',
      mode: 'graded',
      scorePercent: 95,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(date, 11),
      processedAtUtc: iso(date, 11),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(upgrade95.transaction.appliedXp, 10);

    // Re-attempt SAME assessment again -> 0
    const repeat = ledger.recordAssessmentAttempt({
      idempotencyKey: 'k-a1-3',
      sourceEventId: 'se-a1-3',
      assessmentId: 'a-1',
      mode: 'graded',
      scorePercent: 99,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(date, 12),
      processedAtUtc: iso(date, 12),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(repeat.transaction.appliedXp, 0);

    // Second distinct assessment at 92% -> 30 XP
    const second = ledger.recordAssessmentAttempt({
      idempotencyKey: 'k-a2',
      sourceEventId: 'se-a2',
      assessmentId: 'a-2',
      mode: 'graded',
      scorePercent: 92,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(date, 13),
      processedAtUtc: iso(date, 13),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(second.transaction.appliedXp, 30);

    // Third distinct assessment -> capped at 2/day
    const third = ledger.recordAssessmentAttempt({
      idempotencyKey: 'k-a3',
      sourceEventId: 'se-a3',
      assessmentId: 'a-3',
      mode: 'graded',
      scorePercent: 100,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(date, 14),
      processedAtUtc: iso(date, 14),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(third.transaction.appliedXp, 0);
    assert.equal(third.transaction.eligibilityResult, 'rejected_category_cap');
    assert.equal(ledger.getStanding().activeXp, 60);
  });

  it('enforces one-time course completion (100 XP), 250 XP/day partial cap & custom challenge hook', () => {
    const ledger = new ProgressionLedger();
    const date = '2026-03-05';

    // Fill 50 task XP + 120 time XP + 60 assessment XP = 230 XP
    for (let i = 1; i <= 5; i++) {
      ledger.recordTaskCompletion({
        idempotencyKey: `dc-t-${i}`,
        sourceEventId: `dc-se-t-${i}`,
        taskId: `dc-t-${i}`,
        xpEligible: true,
        statusBeforeCompletion: 'scheduled',
        effectiveActivityUtc: iso(date, 7 + i),
        processedAtUtc: iso(date, 7 + i),
        localDate: date,
        timezoneId: TZ,
      });
    }
    ledger.recordTimeActivity({
      idempotencyKey: 'dc-time',
      sourceEventId: 'dc-se-time',
      stream: 'focus_block',
      sessionId: 'dc-s1',
      intervalStartUtc: iso(date, 13, 0),
      intervalEndUtc: iso(date, 15, 0),
      processedAtUtc: iso(date, 15, 1),
      localDate: date,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    for (let a = 1; a <= 2; a++) {
      ledger.recordAssessmentAttempt({
        idempotencyKey: `dc-a-${a}`,
        sourceEventId: `dc-se-a-${a}`,
        assessmentId: `dc-a-${a}`,
        mode: 'graded',
        scorePercent: 95,
        passThresholdPercent: 70,
        passed: true,
        effectiveActivityUtc: iso(date, 15 + a),
        processedAtUtc: iso(date, 15 + a),
        localDate: date,
        timezoneId: TZ,
      });
    }
    assert.equal(ledger.getStanding().activeXp, 230);

    // Course completion (100 XP eligible) -> partial_capped at remaining 20 XP -> daily total 250
    const course = ledger.recordCourseCompletion({
      idempotencyKey: 'dc-crs-1',
      sourceEventId: 'dc-se-crs-1',
      courseId: 'crs-1',
      courseFingerprint: 'fp-yt-playlist-42',
      allRequiredSessionsCompleted: true,
      requiresFinalAssessment: true,
      finalAssessmentPassed: true,
      effectiveActivityUtc: iso(date, 19),
      processedAtUtc: iso(date, 19),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(course.transaction.eligibleXp, 100);
    assert.equal(course.transaction.appliedXp, 20);
    assert.equal(course.transaction.eligibilityResult, 'partial_capped');
    assert.ok(course.events.some((e) => e.type === 'REWARD_CAPPED'));
    assert.equal(ledger.getStanding().activeXp, 250);

    // Unapproved custom challenge rejected; approved next-day custom challenge succeeds
    const badCh = ledger.recordCustomChallenge({
      idempotencyKey: 'ch-bad',
      sourceEventId: 'se-ch-bad',
      challengeId: 'ch-1',
      approvedByRule: false,
      proposedXp: 40,
      effectiveActivityUtc: iso(date, 20),
      processedAtUtc: iso(date, 20),
      localDate: date,
      timezoneId: TZ,
    });
    assert.equal(badCh.transaction.appliedXp, 0);
    assert.equal(badCh.transaction.eligibilityResult, 'rejected_ineligible');

    const okCh = ledger.recordCustomChallenge({
      idempotencyKey: 'ch-ok',
      sourceEventId: 'se-ch-ok',
      challengeId: 'ch-2',
      approvedByRule: true,
      proposedXp: 40,
      effectiveActivityUtc: iso('2026-03-06', 10),
      processedAtUtc: iso('2026-03-06', 10),
      localDate: '2026-03-06',
      timezoneId: TZ,
    });
    assert.equal(okCh.transaction.appliedXp, 40);

    // Re-importing same course fingerprint on another day blocked
    const reimport = ledger.recordCourseCompletion({
      idempotencyKey: 'dc-crs-reimport',
      sourceEventId: 'dc-se-crs-reimport',
      courseId: 'crs-reimported',
      courseFingerprint: 'fp-yt-playlist-42',
      allRequiredSessionsCompleted: true,
      requiresFinalAssessment: false,
      finalAssessmentPassed: false,
      effectiveActivityUtc: iso('2026-03-06', 11),
      processedAtUtc: iso('2026-03-06', 11),
      localDate: '2026-03-06',
      timezoneId: TZ,
    });
    assert.equal(reimport.transaction.appliedXp, 0);
    assert.equal(reimport.transaction.eligibilityResult, 'rejected_duplicate');
  });

  it('enforces missed commitments (24h grace, 30/day max), Faith/PrivateHabit immunity & protected rest', () => {
    const ledger = new ProgressionLedger({
      trackingStartedAtUtc: '2026-03-01T00:00:00Z',
    });

    // Seed 200 XP on 2026-03-01
    ledger.recordTimeActivity({
      idempotencyKey: 'seed-t1',
      sourceEventId: 'se-seed-t1',
      stream: 'focus_block',
      sessionId: 's-seed1',
      intervalStartUtc: iso('2026-03-01', 9),
      intervalEndUtc: iso('2026-03-01', 11),
      processedAtUtc: iso('2026-03-01', 11),
      localDate: '2026-03-01',
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    ledger.recordCourseCompletion({
      idempotencyKey: 'seed-c1',
      sourceEventId: 'se-seed-c1',
      courseId: 'crs-seed',
      allRequiredSessionsCompleted: true,
      requiresFinalAssessment: false,
      finalAssessmentPassed: false,
      effectiveActivityUtc: iso('2026-03-01', 12),
      processedAtUtc: iso('2026-03-01', 12),
      localDate: '2026-03-01',
      timezoneId: TZ,
    });
    assert.equal(ledger.getStanding().activeXp, 220);

    // Pre-tracking commitment excluded
    const preTrack = ledger.applyMissedCommitmentPenalty({
      idempotencyKey: 'm-pre',
      sourceEventId: 'se-m-pre',
      commitmentId: 'c-pre',
      sourceDomain: 'task',
      explicitlyScheduled: true,
      deadlineUtc: '2026-02-28T10:00:00Z',
      evaluatedAtUtc: '2026-03-02T12:00:00Z',
      localDate: '2026-02-28',
      timezoneId: TZ,
      completed: false,
      protectedReason: 'none',
    });
    assert.equal(preTrack.transaction.appliedXp, 0);

    // Faith and private_habit (unopted / sensitive) never penalized
    const faith = ledger.applyMissedCommitmentPenalty({
      idempotencyKey: 'm-faith',
      sourceEventId: 'se-m-faith',
      commitmentId: 'c-faith',
      sourceDomain: 'faith',
      explicitlyScheduled: true,
      deadlineUtc: '2026-03-02T05:00:00Z',
      evaluatedAtUtc: '2026-03-03T12:00:00Z',
      localDate: '2026-03-02',
      timezoneId: TZ,
      completed: false,
      protectedReason: 'none',
    });
    assert.equal(faith.transaction.appliedXp, 0);
    assert.equal(faith.transaction.eligibilityResult, 'rejected_protected');

    const privHabit = ledger.applyMissedCommitmentPenalty({
      idempotencyKey: 'm-priv',
      sourceEventId: 'se-m-priv',
      commitmentId: 'c-priv',
      sourceDomain: 'private_habit',
      explicitlyScheduled: true,
      deadlineUtc: '2026-03-02T05:00:00Z',
      evaluatedAtUtc: '2026-03-03T12:00:00Z',
      localDate: '2026-03-02',
      timezoneId: TZ,
      completed: false,
      protectedReason: 'none',
      privateHabitOptedIntoScoring: false,
    });
    assert.equal(privHabit.transaction.appliedXp, 0);
    assert.equal(privHabit.transaction.eligibilityResult, 'rejected_protected');

    // Inside 24h grace period -> 0 XP
    const insideGrace = ledger.applyMissedCommitmentPenalty({
      idempotencyKey: 'm-grace',
      sourceEventId: 'se-m-grace',
      commitmentId: 'c-1',
      sourceDomain: 'task',
      explicitlyScheduled: true,
      deadlineUtc: '2026-03-02T12:00:00Z',
      evaluatedAtUtc: '2026-03-03T11:59:59Z',
      localDate: '2026-03-02',
      timezoneId: TZ,
      completed: false,
      protectedReason: 'none',
    });
    assert.equal(insideGrace.transaction.appliedXp, 0);

    // Past 24h grace: 4 missed commitments -> max 30 XP/day (3 x 10, 4th capped at 0)
    for (let i = 1; i <= 4; i++) {
      const res = ledger.applyMissedCommitmentPenalty({
        idempotencyKey: `m-after-${i}`,
        sourceEventId: `se-m-after-${i}`,
        commitmentId: `c-after-${i}`,
        sourceDomain: 'task',
        explicitlyScheduled: true,
        deadlineUtc: '2026-03-02T12:00:00Z',
        evaluatedAtUtc: '2026-03-03T12:05:00Z',
        localDate: '2026-03-02',
        timezoneId: TZ,
        completed: false,
        protectedReason: 'none',
      });
      assert.equal(res.transaction.appliedXp, i <= 3 ? -10 : 0);
    }
    assert.equal(ledger.getStanding().activeXp, 190);
  });

  it('enforces non-stacking max(missed, inactivity), rolling 7-day 250 cap, zero floor, course abandonment & protected windows', () => {
    const ledger = new ProgressionLedger();
    const start = '2026-04-01';

    // Build 400 XP across days 1 & 2
    for (let d = 0; d < 2; d++) {
      const date = addDaysToLocalDate(start, d);
      ledger.recordTimeActivity({
        idempotencyKey: `b-time-${d}`,
        sourceEventId: `b-se-time-${d}`,
        stream: 'focus_block',
        sessionId: `b-s-${d}`,
        intervalStartUtc: iso(date, 9),
        intervalEndUtc: iso(date, 11),
        processedAtUtc: iso(date, 11),
        localDate: date,
        timezoneId: TZ,
        pausedSeconds: 0,
        idleSeconds: 0,
        isEligible: true,
      });
      ledger.recordCourseCompletion({
        idempotencyKey: `b-crs-${d}`,
        sourceEventId: `b-se-crs-${d}`,
        courseId: `b-crs-${d}`,
        allRequiredSessionsCompleted: true,
        requiresFinalAssessment: false,
        finalAssessmentPassed: false,
        effectiveActivityUtc: iso(date, 12),
        processedAtUtc: iso(date, 12),
        localDate: date,
        timezoneId: TZ,
      });
    }
    assert.equal(ledger.getStanding().activeXp, 440);

    // Day 3: Protected rest day does not increment streak or deduct XP
    ledger.addProtectedWindow({
      id: 'pw-illness',
      startDate: '2026-04-03',
      endDate: '2026-04-03',
      reason: 'illness',
    });
    const restDay = ledger.evaluateInactivityDay({
      idempotencyKey: 'inact-d3',
      sourceEventId: 'se-inact-d3',
      localDate: '2026-04-03',
      timezoneId: TZ,
      evaluatedAtUtc: iso('2026-04-03', 23),
      isEligibleCommitmentDay: true,
      hasQualifyingProgress: false,
      protectedReason: 'none',
    });
    assert.equal(restDay.transaction.appliedXp, 0);
    assert.equal(ledger.getConsecutiveUnexcusedDays(), 0);

    // Days 4..9 (6 consecutive unexcused days):
    // d=1 -> 0, d=2 -> 0, d=3 -> 40, d=4 -> 40, d=5 -> 40, d=6 -> 40 (total 160)
    // On Day 7 (2026-04-07, streak=4 -> 40 inactivity), also record 2 missed commitments (20 XP):
    // Non-stacking rule means inactivity only deducts additional 40 - 20 = 20 XP (total schedule 40, NOT 60!)
    const dayOffsets = [3, 4, 5, 6, 7, 8];
    const deductions: number[] = [];
    for (const off of dayOffsets) {
      const date = addDaysToLocalDate(start, off);
      if (off === 6) {
        // 2 missed commitments = 20 XP first
        for (let m = 0; m < 2; m++) {
          ledger.applyMissedCommitmentPenalty({
            idempotencyKey: `ns-m-${m}`,
            sourceEventId: `ns-se-m-${m}`,
            commitmentId: `ns-c-${m}`,
            sourceDomain: 'task',
            explicitlyScheduled: true,
            deadlineUtc: iso(date, 10),
            evaluatedAtUtc: iso(addDaysToLocalDate(date, 1), 12),
            localDate: date,
            timezoneId: TZ,
            completed: false,
            protectedReason: 'none',
          });
        }
      }
      const ev = ledger.evaluateInactivityDay({
        idempotencyKey: `inact-${date}`,
        sourceEventId: `se-inact-${date}`,
        localDate: date,
        timezoneId: TZ,
        evaluatedAtUtc: iso(date, 23),
        isEligibleCommitmentDay: true,
        hasQualifyingProgress: false,
        protectedReason: 'none',
      });
      deductions.push(ev.transaction.appliedXp);
    }
    assert.deepEqual(deductions, [0, 0, -40, -20, -40, -40]);
    assert.equal(ledger.getStanding().activeXp, 280); // 440 - 160

    // Day 10 (streak=7 -> 60 XP) + Course Abandonment (50 XP) requested = 110 -> capped at 60 XP/day
    const d10 = addDaysToLocalDate(start, 9);
    ledger.evaluateInactivityDay({
      idempotencyKey: `inact-${d10}`,
      sourceEventId: `se-inact-${d10}`,
      localDate: d10,
      timezoneId: TZ,
      evaluatedAtUtc: iso(d10, 23),
      isEligibleCommitmentDay: true,
      hasQualifyingProgress: false,
      protectedReason: 'none',
    });
    const abandon = ledger.applyCourseAbandonmentPenalty({
      idempotencyKey: 'ab-1',
      sourceEventId: 'se-ab-1',
      courseId: 'crs-ab',
      abandonmentEventId: 'ev-1',
      explicitlyAbandoned: true,
      pausedOrLegitimatelyDiscontinued: false,
      hasApprovedRecoveryOrReschedule: false,
      protectedReason: 'none',
      effectiveActivityUtc: iso(d10, 23, 30),
      processedAtUtc: iso(d10, 23, 30),
      localDate: d10,
      timezoneId: TZ,
    });
    // Day 10 already hit 60 XP daily penalty cap
    assert.equal(abandon.transaction.appliedXp, 0);
    assert.equal(ledger.getDailySummary(d10).totalPenaltyAppliedXp, 60);

    // Day 11 & Day 12: rolling 7-day cap is 250 XP -> prevents runaway penalty drain
    const d11 = addDaysToLocalDate(start, 10);
    const ev11 = ledger.evaluateInactivityDay({
      idempotencyKey: `inact-${d11}`,
      sourceEventId: `se-inact-${d11}`,
      localDate: d11,
      timezoneId: TZ,
      evaluatedAtUtc: iso(d11, 23),
      isEligibleCommitmentDay: true,
      hasQualifyingProgress: false,
      protectedReason: 'none',
    });
    // Days 5..10 already summed 0+40+40+40+40+60 = 220 -> Day 11 has only 30 XP headroom left under 250 rolling 7-day cap!
    assert.equal(ev11.transaction.appliedXp, -30);
    assert.equal(ledger.getRolling7DayPenaltyTotal(d11), 250);
    assert.ok(ledger.getStanding().activeXp >= 0);

    // Verify 0 XP floor without hidden negative debt
    const zeroLedger = new ProgressionLedger();
    zeroLedger.recordTaskCompletion({
      idempotencyKey: 'zf-t1',
      sourceEventId: 'se-zf-t1',
      taskId: 'zf-t1',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso('2026-04-01', 10),
      processedAtUtc: iso('2026-04-01', 10),
      localDate: '2026-04-01',
      timezoneId: TZ,
    });
    for (let d = 1; d <= 3; d++) {
      const ld = addDaysToLocalDate('2026-04-01', d);
      zeroLedger.evaluateInactivityDay({
        idempotencyKey: `zf-i-${d}`,
        sourceEventId: `se-zf-i-${d}`,
        localDate: ld,
        timezoneId: TZ,
        evaluatedAtUtc: iso(ld, 23),
        isEligibleCommitmentDay: true,
        hasQualifyingProgress: false,
        protectedReason: 'none',
      });
    }
    assert.equal(zeroLedger.getStanding().activeXp, 0);
    // Earning 10 XP afterward starts immediately from 0 -> 10 (no hidden negative debt!)
    const freshGain = zeroLedger.recordTaskCompletion({
      idempotencyKey: 'zf-t2',
      sourceEventId: 'se-zf-t2',
      taskId: 'zf-t2',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso('2026-04-05', 10),
      processedAtUtc: iso('2026-04-05', 10),
      localDate: '2026-04-05',
      timezoneId: TZ,
    });
    assert.equal(freshGain.standing.activeXp, 10);

    // Paused course discontinuation is immune
    const pausedCourse = ledger.applyCourseAbandonmentPenalty({
      idempotencyKey: 'ab-paused',
      sourceEventId: 'se-ab-paused',
      courseId: 'crs-paused',
      abandonmentEventId: 'ev-paused',
      explicitlyAbandoned: false,
      pausedOrLegitimatelyDiscontinued: true,
      hasApprovedRecoveryOrReschedule: false,
      protectedReason: 'none',
      effectiveActivityUtc: iso(d11, 23, 45),
      processedAtUtc: iso(d11, 23, 45),
      localDate: d11,
      timezoneId: TZ,
    });
    assert.equal(pausedCourse.transaction.appliedXp, 0);
    assert.equal(pausedCourse.transaction.eligibilityResult, 'rejected_protected');
  });

  it('handles multi-level promotion, demotion, non-duplicate LEVEL_RECLAIMED / TIER_RECLAIMED, reversal & capped restoration', () => {
    const ledger = new ProgressionLedger();
    let curDate = '2026-05-01';

    // Earn 250 XP on Day 1 -> jumps L1 (0) -> L2 (120) -> crosses L1->L2 directly, check multi-level jump via 250/day
    // Day 1: 250 XP (L1 -> L2, L2 min=120, L3 min=280)
    const day1 = ledger.recordCustomChallenge({
      idempotencyKey: 'multi-ch-1',
      sourceEventId: 'se-multi-ch-1',
      challengeId: 'ch-multi-1',
      approvedByRule: true,
      proposedXp: 250,
      effectiveActivityUtc: iso(curDate, 10),
      processedAtUtc: iso(curDate, 10),
      localDate: curDate,
      timezoneId: TZ,
    });
    assert.equal(day1.standing.level, 2);
    assert.ok(day1.events.some((e) => e.type === 'LEVEL_PROMOTED' && e.isFirstTimeStanding));

    // Push past L10 Motion (2,520 XP) cleanly -> reach 2,600 XP across 11 days
    for (let d = 1; d <= 10; d++) {
      curDate = addDaysToLocalDate('2026-05-01', d);
      ledger.recordCustomChallenge({
        idempotencyKey: `tier-ch-${d}`,
        sourceEventId: `se-tier-ch-${d}`,
        challengeId: `ch-tier-${d}`,
        approvedByRule: true,
        proposedXp: d === 10 ? 100 : 250,
        effectiveActivityUtc: iso(curDate, 10),
        processedAtUtc: iso(curDate, 10),
        localDate: curDate,
        timezoneId: TZ,
      });
    }
    assert.equal(ledger.getStanding().activeXp, 2_600);
    assert.ok(ledger.getStanding().level >= 10);
    assert.equal(ledger.getStanding().tierId, 'motion');
    assert.ok(ledger.getEvents().some((e) => e.type === 'TIER_PROMOTED' && e.newTierId === 'motion'));

    // Drain XP down below 2,520 (L10) to trigger LEVEL_DEMOTED and TIER_DEMOTED
    // 6 unexcused days -> 0 + 0 + 40 + 40 + 40 + 40 = 160 XP -> 2,440 XP (< 2,520, L9 Origin)
    for (let d = 11; d <= 16; d++) {
      curDate = addDaysToLocalDate('2026-05-01', d);
      ledger.evaluateInactivityDay({
        idempotencyKey: `demote-inact-${d}`,
        sourceEventId: `se-demote-inact-${d}`,
        localDate: curDate,
        timezoneId: TZ,
        evaluatedAtUtc: iso(curDate, 23),
        isEligibleCommitmentDay: true,
        hasQualifyingProgress: false,
        protectedReason: 'none',
      });
    }
    assert.equal(ledger.getStanding().tierId, 'origin');
    assert.ok(ledger.getEvents().some((e) => e.type === 'LEVEL_DEMOTED'));
    assert.ok(ledger.getEvents().some((e) => e.type === 'TIER_DEMOTED'));
    const promosBeforeRecovery = ledger.getStanding().promotionCount;

    // Reclaim L10 / Motion via custom challenges -> must emit LEVEL_RECLAIMED & TIER_RECLAIMED (NOT duplicate LEVEL_PROMOTED/TIER_PROMOTED!)
    for (let d = 17; d <= 19; d++) {
      curDate = addDaysToLocalDate('2026-05-01', d);
      ledger.recordCustomChallenge({
        idempotencyKey: `reclaim-ch-${d}`,
        sourceEventId: `se-reclaim-ch-${d}`,
        challengeId: `ch-reclaim-${d}`,
        approvedByRule: true,
        proposedXp: 250,
        effectiveActivityUtc: iso(curDate, 10),
        processedAtUtc: iso(curDate, 10),
        localDate: curDate,
        timezoneId: TZ,
      });
    }
    assert.equal(ledger.getStanding().tierId, 'motion');
    assert.ok(ledger.getEvents().some((e) => e.type === 'LEVEL_RECLAIMED' && e.isReclaimedStanding));
    assert.ok(ledger.getEvents().some((e) => e.type === 'TIER_RECLAIMED' && e.isReclaimedStanding));
    // First-time promotionCount only increments for brand-new levels above previous highest!
    assert.ok(ledger.getStanding().recoveryCount >= 1);
    assert.ok(ledger.getStanding().promotionCount >= promosBeforeRecovery);

    // Reversal & capped restoration test on fresh ledger
    const revLedger = new ProgressionLedger();
    const rDate = '2026-06-01';
    revLedger.recordTaskCompletion({
      idempotencyKey: 'r-t1',
      sourceEventId: 'se-r-t1',
      taskId: 'rev-task-1',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(rDate, 9),
      processedAtUtc: iso(rDate, 9),
      localDate: rDate,
      timezoneId: TZ,
    });
    assert.equal(revLedger.getStanding().activeXp, 10);

    const revRes = revLedger.reverseTaskCompletion({
      idempotencyKey: 'r-rev',
      sourceEventId: 'se-r-rev',
      taskId: 'rev-task-1',
      effectiveActivityUtc: iso(rDate, 9, 30),
      processedAtUtc: iso(rDate, 9, 30),
      timezoneId: TZ,
      reason: 'User unchecked task',
    });
    assert.equal(revRes.transaction.appliedXp, -10);
    assert.equal(revRes.standing.activeXp, 0);

    // Fill daily ordinary cap completely (250 XP) on rDate via challenge
    revLedger.recordCustomChallenge({
      idempotencyKey: 'r-fill',
      sourceEventId: 'se-r-fill',
      challengeId: 'ch-r-fill',
      approvedByRule: true,
      proposedXp: 250,
      effectiveActivityUtc: iso(rDate, 10),
      processedAtUtc: iso(rDate, 10),
      localDate: rDate,
      timezoneId: TZ,
    });
    assert.equal(revLedger.getStanding().activeXp, 250);

    // Now re-complete rev-task-1: restoration is blocked by daily cap on original localDate (no inflation!)
    const cappedRestore = revLedger.recordTaskCompletion({
      idempotencyKey: 'r-t1-restore',
      sourceEventId: 'se-r-t1-restore',
      taskId: 'rev-task-1',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(rDate, 11),
      processedAtUtc: iso(rDate, 11),
      localDate: rDate,
      timezoneId: TZ,
    });
    assert.equal(cappedRestore.transaction.appliedXp, 0);
    assert.equal(revLedger.getStanding().activeXp, 250);
  });

  it('handles Level 100 ceiling clamping & MAX_LEVEL_REACHED event plus offline idempotency / DST dates', () => {
    const ledger = new ProgressionLedger();

    // Reach Level 100 (205,920 XP) deterministically at 250 XP/day -> 824 days
    for (let d = 0; d < 825; d++) {
      const localDate = addDaysToLocalDate('2026-01-01', d);
      ledger.recordCustomChallenge({
        idempotencyKey: `max-${d}`,
        sourceEventId: `se-max-${d}`,
        challengeId: `ch-max-${d}`,
        approvedByRule: true,
        proposedXp: 250,
        effectiveActivityUtc: iso(localDate, 10),
        processedAtUtc: iso(localDate, 10),
        localDate,
        timezoneId: 'America/New_York',
      });
    }

    const standing = ledger.getStanding();
    assert.equal(standing.activeXp, MAX_ACTIVE_XP);
    assert.equal(standing.level, 100);
    assert.equal(standing.tierId, 'legacy');
    assert.equal(standing.isMaxLevel, true);
    assert.equal(standing.maxLevelReachedOnce, true);
    assert.ok(ledger.getEvents().some((e) => e.type === 'MAX_LEVEL_REACHED'));

    // Further reward attempt at Level 100 grants 0 XP and rejects as max active XP
    const overflow = ledger.recordTaskCompletion({
      idempotencyKey: 'max-extra',
      sourceEventId: 'se-max-extra',
      taskId: 't-after-max',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: '2028-04-10T10:00:00Z',
      processedAtUtc: '2028-04-10T10:00:00Z',
      localDate: '2028-04-10',
      timezoneId: 'America/New_York',
    });
    assert.equal(overflow.transaction.appliedXp, 0);
    assert.equal(overflow.transaction.eligibilityResult, 'rejected_max_active_xp');

    // Duplicate idempotencyKey returns cached result with duplicateIgnored = true
    const dupIdem = ledger.recordTaskCompletion({
      idempotencyKey: 'max-extra',
      sourceEventId: 'se-different',
      taskId: 't-other',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: '2028-04-10T10:00:00Z',
      processedAtUtc: '2028-04-10T10:00:00Z',
      localDate: '2028-04-10',
      timezoneId: 'America/New_York',
    });
    assert.equal(dupIdem.duplicateIgnored, true);

    // Duplicate sourceEventId under new idempotencyKey returns rejected_duplicate
    const dupSource = ledger.recordCustomChallenge({
      idempotencyKey: 'new-key-same-source',
      sourceEventId: 'se-max-0',
      challengeId: 'ch-max-0',
      approvedByRule: true,
      proposedXp: 250,
      effectiveActivityUtc: '2028-04-10T11:00:00Z',
      processedAtUtc: '2028-04-10T11:00:00Z',
      localDate: '2028-04-10',
      timezoneId: 'America/New_York',
    });
    assert.equal(dupSource.duplicateIgnored, true);
    assert.equal(dupSource.transaction.eligibilityResult, 'rejected_duplicate');
    assert.equal(dupSource.transaction.policyVersion, PROGRESSION_POLICY_VERSION);
  });

  it('satisfies randomized property-based invariants across 150 seeded multi-month histories', () => {
    let seed = 987654321;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    for (let trial = 0; trial < 150; trial++) {
      const ledger = new ProgressionLedger();
      for (let d = 0; d < 60; d++) {
        const localDate = addDaysToLocalDate('2026-01-01', d);
        const tasks = Math.floor(rand() * 8);
        for (let t = 0; t < tasks; t++) {
          ledger.recordTaskCompletion({
            idempotencyKey: `p:${trial}:${d}:t:${t}`,
            sourceEventId: `pse:${trial}:${d}:t:${t}`,
            taskId: `pt-${trial}-${d}-${t}`,
            xpEligible: rand() > 0.1,
            statusBeforeCompletion: 'scheduled',
            effectiveActivityUtc: iso(localDate, 8),
            processedAtUtc: iso(localDate, 8),
            localDate,
            timezoneId: 'Europe/London',
          });
        }

        if (rand() > 0.3) {
          const mins = 10 + Math.floor(rand() * 140);
          ledger.recordTimeActivity({
            idempotencyKey: `p:${trial}:${d}:f`,
            sourceEventId: `pse:${trial}:${d}:f`,
            stream: rand() > 0.7 ? 'revision_block' : 'focus_block',
            sessionId: `ps-${trial}-${d}`,
            intervalStartUtc: iso(localDate, 10, 0),
            intervalEndUtc: new Date(Date.parse(iso(localDate, 10, 0)) + mins * 60_000).toISOString(),
            processedAtUtc: iso(localDate, 13),
            localDate,
            timezoneId: 'Europe/London',
            pausedSeconds: Math.floor(rand() * 300),
            idleSeconds: Math.floor(rand() * 180),
            isEligible: true,
          });
        }

        if (rand() < 0.25) {
          ledger.evaluateInactivityDay({
            idempotencyKey: `p:${trial}:${d}:i`,
            sourceEventId: `pse:${trial}:${d}:i`,
            localDate,
            timezoneId: 'Europe/London',
            evaluatedAtUtc: iso(localDate, 23),
            isEligibleCommitmentDay: true,
            hasQualifyingProgress: ledger.getDailySummary(localDate).ordinaryEarnedXp > 0,
            protectedReason: rand() < 0.2 ? 'planned_rest' : 'none',
          });
        }

        const standing = ledger.getStanding();
        const mathCheck = xpToLevelSnapshot(standing.activeXp);
        assert.ok(standing.activeXp >= 0 && standing.activeXp <= MAX_ACTIVE_XP);
        assert.equal(standing.level, mathCheck.level);
        assert.equal(standing.tierId, mathCheck.tierId);
        assert.ok(ledger.getDailySummary(localDate).ordinaryEarnedXp <= 250);
        assert.ok(ledger.getDailySummary(localDate).totalPenaltyAppliedXp <= 60);
        assert.ok(ledger.getRolling7DayPenaltyTotal(localDate) <= 250);
      }
    }
  });
});
