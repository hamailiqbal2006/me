import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SegmentBoundaryInput } from '@me/contracts';
import {
  buildAdaptiveRemainingSources,
  buildAuthoritativeLearningPlan,
  buildLinearVideoExtents,
  calculateAdaptiveSessionProgress,
  createDailySkipBudget,
  detectScheduleConflicts,
  evaluateIntentionalSkip,
  getCourseDisplayTitle,
  linearOffsetToVideoPosition,
  MAX_DAILY_SKIP_ALLOWANCE_SEC,
  recalculateAdaptiveRemainingPlan,
  sanitizeShortCourseTitle,
  subtractIntervals,
  suggestConflictFreeTimeSlots,
  suggestShortCourseTitle,
  videoPositionToLinearOffset,
} from '../src/index.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Phase 03.1.2 — Short display name, adaptive skip allowance, cursor & 45m conflicts', () => {
  it('derives crisp short display titles while preserving full titles', () => {
    const full = 'Learn AI From Zero in 2027 | Automations, Agents & Full Course [2027]';
    const shortTitle = suggestShortCourseTitle(full);
    assert.equal(shortTitle, 'AI & Automation');
    assert.equal(getCourseDisplayTitle({ title: full, shortTitle }), 'AI & Automation');
    // Blank/NULL short_title must auto-derive clean short title instead of leaking huge YouTube strings
    assert.equal(getCourseDisplayTitle({ title: full, shortTitle: '   ' }), 'AI & Automation');
    assert.equal(
      suggestShortCourseTitle("CS50's Introduction to Artificial Intelligence with Python"),
      'CS50 — Artificial Intelligence'
    );
    assert.equal(
      suggestShortCourseTitle('CS50 (2026) – Full Computer Science University Course'),
      'CS50 — Computer Science'
    );
    assert.equal(sanitizeShortCourseTitle('  AI & Automation  ', full), 'AI & Automation');
  });

  it('reserves 30m study + 15m exam = 45m calendar slots and detects 45m overlaps cleanly', () => {
    const plan = buildAuthoritativeLearningPlan({
      courseId: 'c_45m',
      planId: 'p_45m',
      sources: [{ sourceVideoId: 'v1', videoId: 'e5ExoaAJtxc', videoTitle: 'AI', durationSec: 3600, orderIndex: 0 }],
      dailyMinutes: 30,
      nowLocalDate: '2026-12-08',
      config: {
        schedulingMode: 'fixed_duration',
        startDateLocal: '2026-12-08',
        selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
        preferredTimeLocal: '19:30',
        timezoneId: 'UTC',
      },
    });

    assert.equal(plan.examDurationMinutes, 15);
    assert.equal(plan.sessions[0].scheduledStartUtc, '2026-12-08T19:30:00.000Z');
    assert.equal(plan.sessions[0].scheduledEndUtc, '2026-12-08T20:00:00.000Z');
    assert.equal(plan.sessions[0].reservedEndUtc, '2026-12-08T20:15:00.000Z');

    // Overlaps during exam tail [20:05..20:35]
    const conflicts = detectScheduleConflicts(plan.sessions, [
      {
        courseId: 'other',
        title: 'Evening Deep Work',
        startUtc: '2026-12-08T20:05:00.000Z',
        endUtc: '2026-12-08T20:35:00.000Z',
      },
    ]);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].conflictingTitle, 'Evening Deep Work');

    const freeSlots = suggestConflictFreeTimeSlots({
      sampleDatesLocal: ['2026-12-08'],
      timezoneId: 'UTC',
      blockDurationSec: 45 * 60,
      existingCommitments: [
        {
          courseId: 'other',
          title: 'Evening Block',
          startUtc: '2026-12-08T19:00:00.000Z',
          endUtc: '2026-12-08T20:35:00.000Z',
        },
      ],
      preferredTimeLocal: '19:30',
    });
    assert.ok(freeSlots.length > 0);
    assert.ok(!freeSlots.includes('19:30'));
  });

  it('enforces shared 600s daily skip allowance, snaps back excess seeks, and extends session boundary', () => {
    let budget = createDailySkipBudget({
      courseId: 'c1',
      civilDateLocal: '2026-12-08',
      timezoneId: 'UTC',
    });
    assert.equal(budget.limitSec, MAX_DAILY_SKIP_ALLOWANCE_SEC);
    assert.equal(budget.remainingSec, 600);

    // 5-minute intentional skip [0..300]
    const skip1 = evaluateIntentionalSkip({
      budget,
      sessionId: 's1',
      sourceVideoId: 'sv1',
      videoId: 'e5ExoaAJtxc',
      fromSec: 0,
      toSec: 300,
      videoDurationSec: 99112,
      reason: 'explicit_skip_control',
    });
    assert.equal(skip1.accepted, true);
    assert.equal(skip1.netSkippedSec, 300);
    assert.equal(skip1.updatedBudget.remainingSec, 300);
    budget = skip1.updatedBudget;

    // Duplicate/rewind inside already-skipped range costs 0
    const rewindCheck = evaluateIntentionalSkip({
      budget,
      sessionId: 's1',
      sourceVideoId: 'sv1',
      videoId: 'e5ExoaAJtxc',
      fromSec: 120,
      toSec: 280,
      videoDurationSec: 99112,
      reason: 'explicit_skip_control',
      skippedInVideo: [{ startSec: 0, endSec: 300 }],
    });
    assert.equal(rewindCheck.accepted, true);
    assert.equal(rewindCheck.netSkippedSec, 0);
    assert.equal(rewindCheck.updatedBudget.remainingSec, 300);

    // Seeking beyond remaining 300s (from 600 to 950 = 350s) snaps back cleanly
    const rejectedSeek = evaluateIntentionalSkip({
      budget,
      sessionId: 's1',
      sourceVideoId: 'sv1',
      videoId: 'e5ExoaAJtxc',
      fromSec: 600,
      toSec: 950,
      videoDurationSec: 99112,
      reason: 'native_seek_forward',
    });
    assert.equal(rejectedSeek.accepted, false);
    assert.equal(rejectedSeek.shouldSnapBack, true);
    assert.equal(rejectedSeek.snapBackSec, 600);
    assert.equal(rejectedSeek.updatedBudget.remainingSec, 300);

    // Adaptive boundary must extend from 1800s -> 2100s after skipping [0..300],
    // and skipping NEVER counts toward unique watched seconds.
    const videos: SegmentBoundaryInput[] = [
      { sourceVideoId: 'sv1', videoId: 'e5ExoaAJtxc', videoTitle: 'AI', durationSec: 99112, orderIndex: 0 },
    ];
    const progressBeforeWatch = calculateAdaptiveSessionProgress({
      sessionId: 's1',
      videos,
      sessionStartLinearSec: 0,
      baseDailyTargetSec: 1800,
      rawWatchedLinear: [],
      rawSkippedLinear: [{ startSec: 0, endSec: 300 }],
    });
    assert.equal(progressBeforeWatch.uniqueWatchedSec, 0);
    assert.equal(progressBeforeWatch.skippedSecInSession, 300);
    assert.equal(progressBeforeWatch.requiredWatchSec, 1800);
    assert.equal(progressBeforeWatch.adaptiveEndLinearSec, 2100);
    assert.equal(progressBeforeWatch.eligibleForExam, false);

    // Watching [300..2100] unlocks exam (30:00 unique watched) & advances Session 2 cursor to 2100!
    const progressComplete = calculateAdaptiveSessionProgress({
      sessionId: 's1',
      videos,
      sessionStartLinearSec: 0,
      baseDailyTargetSec: 1800,
      rawWatchedLinear: [{ startSec: 300, endSec: 2100 }],
      rawSkippedLinear: [{ startSec: 0, endSec: 300 }],
    });
    assert.equal(progressComplete.uniqueWatchedSec, 1800);
    assert.equal(progressComplete.eligibleForExam, true);
    assert.equal(progressComplete.nextSessionCursorLinearSec, 2100);

    const nextPlan = recalculateAdaptiveRemainingPlan({
      courseId: 'c1',
      planId: 'p_next',
      videos,
      cursorLinearSec: progressComplete.nextSessionCursorLinearSec,
      nextSessionNumber: 2,
      dailyMinutes: 30,
      nowLocalDate: '2026-12-08',
      config: {
        schedulingMode: 'fixed_duration',
        startDateLocal: '2026-12-09',
        selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
        preferredTimeLocal: '19:30',
        timezoneId: 'UTC',
      },
    });
    assert.ok(nextPlan);
    assert.equal(nextPlan.sessions[0].sessionNumber, 2);
    assert.equal(nextPlan.sessions[0].segments[0].startSec, 2100);
    assert.equal(nextPlan.totalDurationSec, 99112 - 2100);
  });

  it('handles multi-video skip boundaries and recalculates remaining playlist offset cleanly', () => {
    const playlist: SegmentBoundaryInput[] = [
      { sourceVideoId: 'v1', videoId: 'vid00000001', videoTitle: 'Part 1', durationSec: 1200, orderIndex: 0 },
      { sourceVideoId: 'v2', videoId: 'vid00000002', videoTitle: 'Part 2', durationSec: 2400, orderIndex: 1 },
    ];
    const { extents, totalDurationSec } = buildLinearVideoExtents(playlist);
    assert.equal(totalDurationSec, 3600);
    assert.equal(videoPositionToLinearOffset(extents, 'v2', 300), 1500);
    const pos = linearOffsetToVideoPosition(extents, 1500);
    assert.deepEqual(pos, { orderIndex: 1, sourceVideoId: 'v2', videoId: 'vid00000002', positionSec: 300 });

    const remaining = buildAdaptiveRemainingSources(playlist, 1500);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].sourceVideoId, 'v2');
    assert.equal(remaining[0].startOffsetSec, 300);
  });

  it('validates 10,000 randomized adaptive skip, exclusion, boundary & cursor invariants', () => {
    const rng = mulberry32(3122026);
    for (let i = 0; i < 10_000; i += 1) {
      const courseDur = 1200 + Math.floor(rng() * 12000);
      const sessionStart = Math.floor(rng() * Math.max(1, courseDur - 600));
      const dailyQuota = 600 + Math.floor(rng() * 1800);
      let budget = createDailySkipBudget({
        courseId: 'c_prop',
        civilDateLocal: '2026-12-08',
        timezoneId: 'UTC',
      });

      const skipped: { startSec: number; endSec: number }[] = [];
      const watched: { startSec: number; endSec: number }[] = [];

      // Perform 1..4 random forward skips & watched spans
      const ops = 1 + Math.floor(rng() * 4);
      let cursor = sessionStart;
      for (let op = 0; op < ops && cursor < courseDur - 30; op += 1) {
        const isSkip = rng() > 0.45;
        const step = 30 + Math.floor(rng() * 400);
        const target = Math.min(courseDur, cursor + step);
        if (isSkip) {
          const ev = evaluateIntentionalSkip({
            budget,
            sessionId: 's_prop',
            sourceVideoId: 'v1',
            videoId: 'abcdefghijk',
            fromSec: cursor,
            toSec: target,
            videoDurationSec: courseDur,
            reason: op % 2 === 0 ? 'explicit_skip_control' : 'native_seek_forward',
            watchedInVideo: watched,
            skippedInVideo: skipped,
          });
          budget = ev.updatedBudget;
          if (ev.accepted) {
            for (const iv of ev.createdIntervals) {
              skipped.push({ startSec: iv.startSec, endSec: iv.endSec });
            }
            cursor = ev.targetSec;
          } else {
            assert.ok(budget.usedSec <= 600);
          }
        } else {
          watched.push({ startSec: cursor, endSec: target });
          cursor = target;
        }
      }

      const videos: SegmentBoundaryInput[] = [
        { sourceVideoId: 'v1', videoId: 'abcdefghijk', videoTitle: 'Prop', durationSec: courseDur, orderIndex: 0 },
      ];
      const progress = calculateAdaptiveSessionProgress({
        sessionId: 's_prop',
        videos,
        sessionStartLinearSec: sessionStart,
        baseDailyTargetSec: dailyQuota,
        rawWatchedLinear: watched,
        rawSkippedLinear: skipped,
      });

      // Core non-negotiable invariants:
      assert.ok(budget.usedSec >= 0 && budget.usedSec <= 600);
      assert.equal(budget.usedSec + budget.remainingSec, 600);
      assert.ok(progress.skippedSecInSession <= 600);
      assert.ok(progress.adaptiveEndLinearSec >= progress.nextSessionCursorLinearSec);
      assert.ok(progress.adaptiveEndLinearSec <= courseDur);
      assert.ok(progress.uniqueWatchedSec + progress.skippedSecInSession <= courseDur - sessionStart);
      assert.equal(
        subtractIntervals(watched, skipped).reduce((s, iv) => s + (iv.endSec - iv.startSec), 0) >= 0,
        true
      );
    }
  });
});
