import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ACTIVE_XP, ProgressionLedger, addDaysToLocalDate } from '../src/index.ts';

const TZ = 'UTC';

function iso(localDate: string, hour: number, minute = 0): string {
  return `${localDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`;
}

describe('Adversarial Progression & Exploit Resistance Suite (Phase 02.1.1)', () => {
  it('1–5. blocks rapid repeated tasks, loop reverse/restore abuse, duplicate IDs, fingerprint recreation & subtasks', () => {
    const ledger = new ProgressionLedger();
    const d1 = '2026-07-01';

    // 1 & 3: Rapid repeated completions & duplicate task identities
    for (let i = 0; i < 20; i++) {
      const res = ledger.recordTaskCompletion({
        idempotencyKey: `rapid-${i}`,
        sourceEventId: `se-rapid-${i}`,
        taskId: 'task-rapid-1',
        accomplishmentFingerprint: 'ship-feature-alpha',
        xpEligible: true,
        statusBeforeCompletion: 'scheduled',
        effectiveActivityUtc: iso(d1, 9),
        processedAtUtc: iso(d1, 9),
        localDate: d1,
        timezoneId: TZ,
      });
      assert.equal(res.transaction.appliedXp, i === 0 ? 10 : 0);
    }
    assert.equal(ledger.getStanding().activeXp, 10);

    // 2: Repeated reversal & restoration loop cannot inflate active XP above +10
    for (let cycle = 0; cycle < 15; cycle++) {
      const rev = ledger.reverseTaskCompletion({
        idempotencyKey: `loop-rev-${cycle}`,
        sourceEventId: `se-loop-rev-${cycle}`,
        taskId: 'task-rapid-1',
        effectiveActivityUtc: iso(d1, 10),
        processedAtUtc: iso(d1, 10),
        timezoneId: TZ,
      });
      assert.equal(rev.transaction.appliedXp, -10);
      assert.equal(rev.standing.activeXp, 0);

      const rest = ledger.recordTaskCompletion({
        idempotencyKey: `loop-rest-${cycle}`,
        sourceEventId: `se-loop-rest-${cycle}`,
        taskId: 'task-rapid-1',
        xpEligible: true,
        statusBeforeCompletion: 'scheduled',
        effectiveActivityUtc: iso(d1, 10, 5),
        processedAtUtc: iso(d1, 10, 5),
        localDate: d1,
        timezoneId: TZ,
      });
      assert.equal(rest.transaction.appliedXp, 10);
      assert.equal(rest.standing.activeXp, 10);
    }
    assert.equal(ledger.getStanding().activeXp, 10);

    // 4: Delete & recreate equivalent task on later date with whitespace-padded fingerprint blocked
    const d2 = '2026-07-02';
    const recreated = ledger.recordTaskCompletion({
      idempotencyKey: 'recreate-1',
      sourceEventId: 'se-recreate-1',
      taskId: 'task-new-uuid-99',
      accomplishmentFingerprint: '  ship-feature-alpha  ',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(d2, 9),
      processedAtUtc: iso(d2, 9),
      localDate: d2,
      timezoneId: TZ,
    });
    assert.equal(recreated.transaction.appliedXp, 0);
    assert.equal(recreated.transaction.eligibilityResult, 'rejected_duplicate');

    // 5: Splitting work into 10 tiny subtasks earns 0 XP
    for (let s = 0; s < 10; s++) {
      const sub = ledger.recordTaskCompletion({
        idempotencyKey: `sub-${s}`,
        sourceEventId: `se-sub-${s}`,
        taskId: `subtask-${s}`,
        parentTaskId: 'task-rapid-1',
        xpEligible: true,
        statusBeforeCompletion: 'scheduled',
        effectiveActivityUtc: iso(d2, 11),
        processedAtUtc: iso(d2, 11),
        localDate: d2,
        timezoneId: TZ,
      });
      assert.equal(sub.transaction.appliedXp, 0);
      assert.equal(sub.transaction.capOrRejectionReason, 'SUBTASK_PROLIFERATION_BLOCKED');
    }
    assert.equal(ledger.getStanding().activeXp, 10);
  });

  it('6–9. blocks duplicate course/YouTube imports, segment farming & overlapping multi-stream intervals', () => {
    const ledger = new ProgressionLedger();
    const d1 = '2026-07-05';
    const d2 = '2026-07-06';

    // 6: First course completion earns 100 XP; re-importing under new courseId with same fingerprint blocked
    const crs1 = ledger.recordCourseCompletion({
      idempotencyKey: 'c1',
      sourceEventId: 'se-c1',
      courseId: 'crs-orig',
      courseFingerprint: 'yt-playlist:PL12345',
      allRequiredSessionsCompleted: true,
      requiresFinalAssessment: true,
      finalAssessmentPassed: true,
      effectiveActivityUtc: iso(d1, 15),
      processedAtUtc: iso(d1, 15),
      localDate: d1,
      timezoneId: TZ,
    });
    assert.equal(crs1.transaction.appliedXp, 100);

    const crsReimport = ledger.recordCourseCompletion({
      idempotencyKey: 'c2',
      sourceEventId: 'se-c2',
      courseId: 'crs-reimport-uuid',
      courseFingerprint: '  yt-playlist:PL12345 ',
      allRequiredSessionsCompleted: true,
      requiresFinalAssessment: true,
      finalAssessmentPassed: true,
      effectiveActivityUtc: iso(d2, 15),
      processedAtUtc: iso(d2, 15),
      localDate: d2,
      timezoneId: TZ,
    });
    assert.equal(crsReimport.transaction.appliedXp, 0);
    assert.equal(crsReimport.transaction.eligibilityResult, 'rejected_duplicate');

    // 7 & 8: YouTube video segment identity replay blocked across days
    const vidSeg1 = ledger.recordTimeActivity({
      idempotencyKey: 'yt-1',
      sourceEventId: 'se-yt-1',
      stream: 'study_segment',
      sessionId: 'sess-1',
      segmentIdentity: 'yt:dQw4w9WgXcQ:0-900',
      intervalStartUtc: iso(d1, 10, 0),
      intervalEndUtc: iso(d1, 10, 15),
      processedAtUtc: iso(d1, 10, 15),
      localDate: d1,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      verifiedContentSeconds: 900,
      isEligible: true,
    });
    assert.equal(vidSeg1.transaction.appliedXp, 15);

    const vidSegReplay = ledger.recordTimeActivity({
      idempotencyKey: 'yt-replay',
      sourceEventId: 'se-yt-replay',
      stream: 'study_segment',
      sessionId: 'sess-reimported-2',
      segmentIdentity: ' yt:dQw4w9WgXcQ:0-900 ',
      intervalStartUtc: iso(d2, 10, 0),
      intervalEndUtc: iso(d2, 10, 15),
      processedAtUtc: iso(d2, 10, 15),
      localDate: d2,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      verifiedContentSeconds: 900,
      isEligible: true,
    });
    assert.equal(vidSegReplay.transaction.appliedXp, 0);
    assert.equal(vidSegReplay.transaction.eligibilityResult, 'rejected_duplicate');

    // 9: Union overlap check across concurrent Focus, Study, and Revision intervals
    const d3 = '2026-07-07';
    // Focus [09:00..10:00] -> 60m
    const f = ledger.recordTimeActivity({
      idempotencyKey: 'ov-f',
      sourceEventId: 'se-ov-f',
      stream: 'focus_block',
      sessionId: 'ov-s-f',
      intervalStartUtc: iso(d3, 9, 0),
      intervalEndUtc: iso(d3, 10, 0),
      processedAtUtc: iso(d3, 10, 0),
      localDate: d3,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(f.transaction.appliedXp, 60);

    // Study [09:30..10:30] overlaps [09:30..10:00] (30m) -> earns only 30m
    const st = ledger.recordTimeActivity({
      idempotencyKey: 'ov-st',
      sourceEventId: 'se-ov-st',
      stream: 'study_segment',
      sessionId: 'ov-s-st',
      intervalStartUtc: iso(d3, 9, 30),
      intervalEndUtc: iso(d3, 10, 30),
      processedAtUtc: iso(d3, 10, 30),
      localDate: d3,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(st.transaction.appliedXp, 30);

    // Revision [09:15..10:45] overlaps BOTH Focus & Study covering [09:15..10:30] (75m union overlap!) -> only [10:30..10:45] (15m) qualifies!
    const rv = ledger.recordTimeActivity({
      idempotencyKey: 'ov-rv',
      sourceEventId: 'se-ov-rv',
      stream: 'revision_block',
      sessionId: 'ov-s-rv',
      intervalStartUtc: iso(d3, 9, 15),
      intervalEndUtc: iso(d3, 10, 45),
      processedAtUtc: iso(d3, 10, 45),
      localDate: d3,
      timezoneId: TZ,
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(rv.transaction.appliedXp, 15);
  });

  it('10–13. blocks invalid/replayed assessments, partial-cap Day-2 assessment leak, upgrade slot bypass & custom challenge replay', () => {
    const ledger = new ProgressionLedger();
    const d1 = '2026-07-10';
    const d2 = '2026-07-11';

    // 10: Practice / failed / NaN score assessments earn 0
    for (const bad of [
      { mode: 'practice' as const, score: 100, passed: true },
      { mode: 'graded' as const, score: 65, passed: false },
      { mode: 'graded' as const, score: NaN, passed: true },
    ]) {
      const r = ledger.recordAssessmentAttempt({
        idempotencyKey: `bad-a-${String(bad.score)}-${bad.mode}`,
        sourceEventId: `se-bad-a-${String(bad.score)}-${bad.mode}`,
        assessmentId: `a-bad-${String(bad.score)}`,
        mode: bad.mode,
        scorePercent: bad.score,
        passThresholdPercent: 70,
        passed: bad.passed,
        effectiveActivityUtc: iso(d1, 8),
        processedAtUtc: iso(d1, 8),
        localDate: d1,
        timezoneId: TZ,
      });
      assert.equal(r.transaction.appliedXp, 0);
    }

    // 13: Replayed custom challenge with SAME challengeId & DIFFERENT idempotencyKey blocked!
    const ch1 = ledger.recordCustomChallenge({
      idempotencyKey: 'ch-1a',
      sourceEventId: 'se-ch-1a',
      challengeId: 'challenge-unique-1',
      approvedByRule: true,
      proposedXp: 240,
      effectiveActivityUtc: iso(d1, 9),
      processedAtUtc: iso(d1, 9),
      localDate: d1,
      timezoneId: TZ,
    });
    assert.equal(ch1.transaction.appliedXp, 240);

    const chReplay = ledger.recordCustomChallenge({
      idempotencyKey: 'ch-1b-replay',
      sourceEventId: 'se-ch-1b-replay',
      challengeId: 'challenge-unique-1',
      approvedByRule: true,
      proposedXp: 200,
      effectiveActivityUtc: iso(d2, 9),
      processedAtUtc: iso(d2, 9),
      localDate: d2,
      timezoneId: TZ,
    });
    assert.equal(chReplay.transaction.appliedXp, 0);
    assert.equal(chReplay.transaction.eligibilityResult, 'rejected_duplicate');

    // 11: Assessment overflow leak & cross-day upgrade slot bypass check!
    // d1 already has 240/250 XP. Passing assess-leak at 95% (30 eligible) grants remaining 10 XP.
    const cappedAssess = ledger.recordAssessmentAttempt({
      idempotencyKey: 'a-leak-d1',
      sourceEventId: 'se-a-leak-d1',
      assessmentId: 'assess-leak',
      mode: 'graded',
      scorePercent: 95,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(d1, 12),
      processedAtUtc: iso(d1, 12),
      localDate: d1,
      timezoneId: TZ,
    });
    assert.equal(cappedAssess.transaction.appliedXp, 10);
    assert.equal(cappedAssess.transaction.eligibilityResult, 'partial_capped');

    // Retrying assess-leak on d2 must NOT leak the 20 clipped XP!
    const d2LeakAttempt = ledger.recordAssessmentAttempt({
      idempotencyKey: 'a-leak-d2',
      sourceEventId: 'se-a-leak-d2',
      assessmentId: 'assess-leak',
      mode: 'graded',
      scorePercent: 98,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(d2, 10),
      processedAtUtc: iso(d2, 10),
      localDate: d2,
      timezoneId: TZ,
    });
    assert.equal(d2LeakAttempt.transaction.appliedXp, 0);

    // Cross-day score upgrade must respect d2's 2/day assessment slot ceiling!
    // Fill d2 with 2 distinct assessments first:
    ledger.recordAssessmentAttempt({
      idempotencyKey: 'a-d2-1',
      sourceEventId: 'se-a-d2-1',
      assessmentId: 'assess-d2-1',
      mode: 'graded',
      scorePercent: 80,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(d2, 11),
      processedAtUtc: iso(d2, 11),
      localDate: d2,
      timezoneId: TZ,
    });
    ledger.recordAssessmentAttempt({
      idempotencyKey: 'a-d2-2',
      sourceEventId: 'se-a-d2-2',
      assessmentId: 'assess-d2-2',
      mode: 'graded',
      scorePercent: 80,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(d2, 12),
      processedAtUtc: iso(d2, 12),
      localDate: d2,
      timezoneId: TZ,
    });
    // Now try upgrading assess-d2-1 on d3 after exhausting d3's 2/day assessment limit with two others:
    const d3 = '2026-07-12';
    ledger.recordAssessmentAttempt({
      idempotencyKey: 'a-d3-1',
      sourceEventId: 'se-a-d3-1',
      assessmentId: 'assess-d3-1',
      mode: 'graded',
      scorePercent: 80,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(d3, 10),
      processedAtUtc: iso(d3, 10),
      localDate: d3,
      timezoneId: TZ,
    });
    ledger.recordAssessmentAttempt({
      idempotencyKey: 'a-d3-2',
      sourceEventId: 'se-a-d3-2',
      assessmentId: 'assess-d3-2',
      mode: 'graded',
      scorePercent: 80,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(d3, 11),
      processedAtUtc: iso(d3, 11),
      localDate: d3,
      timezoneId: TZ,
    });
    const upgrade3rdSlot = ledger.recordAssessmentAttempt({
      idempotencyKey: 'a-d2-1-upg-on-d3',
      sourceEventId: 'se-a-d2-1-upg-on-d3',
      assessmentId: 'assess-d2-1',
      mode: 'graded',
      scorePercent: 95,
      passThresholdPercent: 70,
      passed: true,
      effectiveActivityUtc: iso(d3, 12),
      processedAtUtc: iso(d3, 12),
      localDate: d3,
      timezoneId: TZ,
    });
    assert.equal(upgrade3rdSlot.transaction.appliedXp, 0);
    assert.equal(upgrade3rdSlot.transaction.eligibilityResult, 'rejected_category_cap');
  });

  it('14–18. blocks localDate spoofing, delayed cross-day restoration cap bypass, delayed rolling penalty breaches & L100 buffering', () => {
    const ledger = new ProgressionLedger();
    const d1 = '2026-08-01';
    const d10 = '2026-08-10';

    // 16: Midnight & timezone spoofing blocked; legitimate midnight-spanning interval allowed
    const spoofed = ledger.recordTaskCompletion({
      idempotencyKey: 'tz-spoof',
      sourceEventId: 'se-tz-spoof',
      taskId: 't-tz-spoof',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: '2026-08-01T15:00:00Z',
      processedAtUtc: '2026-08-01T15:00:00Z',
      localDate: '2026-08-05', // Spoofed future localDate to bypass August 1st limits!
      timezoneId: 'America/New_York',
    });
    assert.equal(spoofed.transaction.appliedXp, 0);
    assert.equal(spoofed.transaction.capOrRejectionReason, 'SPOOFED_OR_MISMATCHED_LOCAL_DATE');

    const midnightValid = ledger.recordTimeActivity({
      idempotencyKey: 'midnight-ok',
      sourceEventId: 'se-midnight-ok',
      stream: 'focus_block',
      sessionId: 'sess-midnight',
      intervalStartUtc: '2026-08-01T23:40:00Z',
      intervalEndUtc: '2026-08-02T00:20:00Z',
      processedAtUtc: '2026-08-02T00:21:00Z',
      localDate: '2026-08-01', // Continuous session started Aug 1 in UTC
      timezoneId: 'UTC',
      pausedSeconds: 0,
      idleSeconds: 0,
      isEligible: true,
    });
    assert.equal(midnightValid.transaction.appliedXp, 40);

    // 15 & 17: Complete task on Aug 1 -> reverse on Aug 1 -> fill Aug 10 (250 XP) -> restore task on Aug 10 MUST NOT push Aug 10 over 250!
    ledger.recordTaskCompletion({
      idempotencyKey: 'cd-t1',
      sourceEventId: 'se-cd-t1',
      taskId: 'cd-task-1',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(d1, 12),
      processedAtUtc: iso(d1, 12),
      localDate: d1,
      timezoneId: TZ,
    });
    ledger.reverseTaskCompletion({
      idempotencyKey: 'cd-t1-rev',
      sourceEventId: 'se-cd-t1-rev',
      taskId: 'cd-task-1',
      effectiveActivityUtc: iso(d1, 13),
      processedAtUtc: iso(d1, 13),
      timezoneId: TZ,
    });
    ledger.recordCustomChallenge({
      idempotencyKey: 'd10-fill',
      sourceEventId: 'se-d10-fill',
      challengeId: 'ch-d10-fill',
      approvedByRule: true,
      proposedXp: 250,
      effectiveActivityUtc: iso(d10, 10),
      processedAtUtc: iso(d10, 10),
      localDate: d10,
      timezoneId: TZ,
    });
    const crossDayRestore = ledger.recordTaskCompletion({
      idempotencyKey: 'cd-t1-restore-d10',
      sourceEventId: 'se-cd-t1-restore-d10',
      taskId: 'cd-task-1',
      xpEligible: true,
      statusBeforeCompletion: 'scheduled',
      effectiveActivityUtc: iso(d10, 12),
      processedAtUtc: iso(d10, 12),
      localDate: d10,
      timezoneId: TZ,
    });
    assert.equal(crossDayRestore.transaction.appliedXp, 0);
    assert.equal(crossDayRestore.transaction.eligibilityResult, 'rejected_daily_cap');
    assert.equal(ledger.getDailySummary(d10).ordinaryEarnedXp, 250);

    // 14: Delayed offline penalty arriving AFTER a subsequent 7-day window hit 250 cap cannot breach 250 rolling sum!
    const pStart = '2026-09-05';
    // Build enough active XP first across earlier dates in August so penalties deduct cleanly
    for (let d = 12; d <= 20; d++) {
      const ld = `2026-08-${String(d).padStart(2, '0')}`;
      ledger.recordCustomChallenge({
        idempotencyKey: `seed-sep-${d}`,
        sourceEventId: `se-seed-sep-${d}`,
        challengeId: `ch-sep-${d}`,
        approvedByRule: true,
        proposedXp: 250,
        effectiveActivityUtc: iso(ld, 10),
        processedAtUtc: iso(ld, 10),
        localDate: ld,
        timezoneId: TZ,
      });
    }
    // Consume 250 penalty across Sep 6..Sep 11 (days 1..6: abandonments/inactivity)
    const dSep6 = addDaysToLocalDate(pStart, 1);
    const dSep7 = addDaysToLocalDate(pStart, 2);
    const dSep8 = addDaysToLocalDate(pStart, 3);
    const dSep9 = addDaysToLocalDate(pStart, 4);
    const dSep10 = addDaysToLocalDate(pStart, 5);
    for (const [idx, ld] of [dSep6, dSep7, dSep8, dSep9, dSep10].entries()) {
      ledger.applyCourseAbandonmentPenalty({
        idempotencyKey: `ab-sep-${idx}`,
        sourceEventId: `se-ab-sep-${idx}`,
        courseId: `crs-sep-${idx}`,
        abandonmentEventId: `ev-sep-${idx}`,
        explicitlyAbandoned: true,
        pausedOrLegitimatelyDiscontinued: false,
        hasApprovedRecoveryOrReschedule: false,
        protectedReason: 'none',
        effectiveActivityUtc: iso(ld, 14),
        processedAtUtc: iso(ld, 14),
        localDate: ld,
        timezoneId: TZ,
      });
    }
    assert.equal(ledger.getRolling7DayPenaltyTotal(dSep10), 250);

    // Now delayed penalty arrives out-of-order for Sep 5 (inside Sep 5..Sep 11 window)!
    const latePenalty = ledger.applyMissedCommitmentPenalty({
      idempotencyKey: 'late-sep5',
      sourceEventId: 'se-late-sep5',
      commitmentId: 'commit-late-sep5',
      sourceDomain: 'task',
      explicitlyScheduled: true,
      deadlineUtc: iso(pStart, 10),
      evaluatedAtUtc: iso(addDaysToLocalDate(pStart, 8), 10),
      localDate: pStart,
      timezoneId: TZ,
      completed: false,
      protectedReason: 'none',
    });
    assert.equal(latePenalty.transaction.appliedXp, 0);
    assert.equal(ledger.getRolling7DayPenaltyTotal(dSep10), 250);
    assert.equal(ledger.getRolling7DayPenaltyTotal(addDaysToLocalDate(pStart, 6)), 250);

    // 18: Maximum-level 205,920 zero-buffering test
    const maxLedger = new ProgressionLedger();
    for (let d = 0; d < 825; d++) {
      const ld = addDaysToLocalDate('2024-01-01', d);
      maxLedger.recordCustomChallenge({
        idempotencyKey: `mx-${d}`,
        sourceEventId: `se-mx-${d}`,
        challengeId: `ch-mx-${d}`,
        approvedByRule: true,
        proposedXp: 250,
        effectiveActivityUtc: iso(ld, 10),
        processedAtUtc: iso(ld, 10),
        localDate: ld,
        timezoneId: TZ,
      });
    }
    assert.equal(maxLedger.getStanding().activeXp, MAX_ACTIVE_XP);

    // Complete course & tasks at Level 100 -> must NOT buffer extra XP!
    const extraDay = '2026-04-10';
    maxLedger.recordCourseCompletion({
      idempotencyKey: 'mx-crs',
      sourceEventId: 'se-mx-crs',
      courseId: 'crs-max',
      allRequiredSessionsCompleted: true,
      requiresFinalAssessment: false,
      finalAssessmentPassed: false,
      effectiveActivityUtc: iso(extraDay, 10),
      processedAtUtc: iso(extraDay, 10),
      localDate: extraDay,
      timezoneId: TZ,
    });
    // Subsequent penalty deducts immediately from 205,920 -> 205,870 (proves zero hidden buffer!)
    maxLedger.applyCourseAbandonmentPenalty({
      idempotencyKey: 'mx-ab',
      sourceEventId: 'se-mx-ab',
      courseId: 'crs-ab-max',
      abandonmentEventId: 'ab-max',
      explicitlyAbandoned: true,
      pausedOrLegitimatelyDiscontinued: false,
      hasApprovedRecoveryOrReschedule: false,
      protectedReason: 'none',
      effectiveActivityUtc: iso(extraDay, 12),
      processedAtUtc: iso(extraDay, 12),
      localDate: extraDay,
      timezoneId: TZ,
    });
    assert.equal(maxLedger.getStanding().activeXp, MAX_ACTIVE_XP - 50);
  });

  it('19–21. blocks duplicate commitment/abandonment penalties, penalty cap circumvention & bogus rank recovery events', () => {
    const ledger = new ProgressionLedger();
    let d = '2026-10-01';

    // Earn 2,600 XP cleanly across 11 days -> L10 Motion
    for (let i = 0; i < 11; i++) {
      d = addDaysToLocalDate('2026-10-01', i);
      ledger.recordCustomChallenge({
        idempotencyKey: `rk-${i}`,
        sourceEventId: `se-rk-${i}`,
        challengeId: `ch-rk-${i}`,
        approvedByRule: true,
        proposedXp: i === 10 ? 100 : 250,
        effectiveActivityUtc: iso(d, 9),
        processedAtUtc: iso(d, 9),
        localDate: d,
        timezoneId: TZ,
      });
    }
    assert.equal(ledger.getStanding().level, 10);
    assert.equal(ledger.getStanding().tierId, 'motion');

    // 19: Duplicate commitmentId & abandonmentEventId penalties rejected cleanly
    const pDay = '2026-10-12';
    const m1 = ledger.applyMissedCommitmentPenalty({
      idempotencyKey: 'dup-p-1',
      sourceEventId: 'se-dup-p-1',
      commitmentId: 'c-same-id',
      sourceDomain: 'task',
      explicitlyScheduled: true,
      deadlineUtc: iso(pDay, 8),
      evaluatedAtUtc: iso('2026-10-13', 10),
      localDate: pDay,
      timezoneId: TZ,
      completed: false,
      protectedReason: 'none',
    });
    const m2Replay = ledger.applyMissedCommitmentPenalty({
      idempotencyKey: 'dup-p-2',
      sourceEventId: 'se-dup-p-2',
      commitmentId: 'c-same-id',
      sourceDomain: 'task',
      explicitlyScheduled: true,
      deadlineUtc: iso(pDay, 8),
      evaluatedAtUtc: iso('2026-10-13', 11),
      localDate: pDay,
      timezoneId: TZ,
      completed: false,
      protectedReason: 'none',
    });
    assert.equal(m1.transaction.appliedXp, -10);
    assert.equal(m2Replay.transaction.appliedXp, 0);
    assert.equal(m2Replay.transaction.eligibilityResult, 'rejected_duplicate');

    const ab1 = ledger.applyCourseAbandonmentPenalty({
      idempotencyKey: 'dup-ab-1',
      sourceEventId: 'se-dup-ab-1',
      courseId: 'crs-ab-same',
      abandonmentEventId: 'ev-ab-same',
      explicitlyAbandoned: true,
      pausedOrLegitimatelyDiscontinued: false,
      hasApprovedRecoveryOrReschedule: false,
      protectedReason: 'none',
      effectiveActivityUtc: iso(pDay, 12),
      processedAtUtc: iso(pDay, 12),
      localDate: pDay,
      timezoneId: TZ,
    });
    const ab2Replay = ledger.applyCourseAbandonmentPenalty({
      idempotencyKey: 'dup-ab-2',
      sourceEventId: 'se-dup-ab-2',
      courseId: 'crs-ab-same',
      abandonmentEventId: 'ev-ab-same',
      explicitlyAbandoned: true,
      pausedOrLegitimatelyDiscontinued: false,
      hasApprovedRecoveryOrReschedule: false,
      protectedReason: 'none',
      effectiveActivityUtc: iso(pDay, 13),
      processedAtUtc: iso(pDay, 13),
      localDate: pDay,
      timezoneId: TZ,
    });
    assert.equal(ab1.transaction.appliedXp, -50);
    assert.equal(ab2Replay.transaction.appliedXp, 0);
    assert.equal(ab2Replay.transaction.eligibilityResult, 'rejected_duplicate');

    // 20: Day already at 60 XP penalty cap rejects further abandonment deduction cleanly
    const ab3Cap = ledger.applyCourseAbandonmentPenalty({
      idempotencyKey: 'cap-ab-3',
      sourceEventId: 'se-cap-ab-3',
      courseId: 'crs-ab-other',
      abandonmentEventId: 'ev-ab-other',
      explicitlyAbandoned: true,
      pausedOrLegitimatelyDiscontinued: false,
      hasApprovedRecoveryOrReschedule: false,
      protectedReason: 'none',
      effectiveActivityUtc: iso(pDay, 14),
      processedAtUtc: iso(pDay, 14),
      localDate: pDay,
      timezoneId: TZ,
    });
    assert.equal(ab3Cap.transaction.appliedXp, 0);
    assert.equal(ledger.getDailySummary(pDay).totalPenaltyAppliedXp, 60);

    // 21: Demote below Motion (2,520 -> 2,490 on pDay -> 2,490 is Origin L9 after additional penalty), then recover cleanly!
    const demoteDay = '2026-10-13';
    ledger.applyCourseAbandonmentPenalty({
      idempotencyKey: 'demote-ab',
      sourceEventId: 'se-demote-ab',
      courseId: 'crs-demote',
      abandonmentEventId: 'ev-demote',
      explicitlyAbandoned: true,
      pausedOrLegitimatelyDiscontinued: false,
      hasApprovedRecoveryOrReschedule: false,
      protectedReason: 'none',
      effectiveActivityUtc: iso(demoteDay, 12),
      processedAtUtc: iso(demoteDay, 12),
      localDate: demoteDay,
      timezoneId: TZ,
    });
    assert.equal(ledger.getStanding().level, 9);
    assert.equal(ledger.getStanding().tierId, 'origin');
    const promoCountBefore = ledger.getStanding().promotionCount;

    const reclaimDay = '2026-10-14';
    const reclaimRes = ledger.recordCustomChallenge({
      idempotencyKey: 'reclaim-1',
      sourceEventId: 'se-reclaim-1',
      challengeId: 'ch-reclaim-1',
      approvedByRule: true,
      proposedXp: 50,
      effectiveActivityUtc: iso(reclaimDay, 10),
      processedAtUtc: iso(reclaimDay, 10),
      localDate: reclaimDay,
      timezoneId: TZ,
    });
    assert.equal(reclaimRes.standing.level, 10);
    assert.equal(reclaimRes.standing.tierId, 'motion');
    assert.ok(reclaimRes.events.some((e) => e.type === 'LEVEL_RECLAIMED'));
    assert.ok(reclaimRes.events.some((e) => e.type === 'TIER_RECLAIMED'));
    assert.ok(!reclaimRes.events.some((e) => e.type === 'LEVEL_PROMOTED'));
    assert.ok(!reclaimRes.events.some((e) => e.type === 'TIER_PROMOTED'));
    assert.equal(reclaimRes.standing.promotionCount, promoCountBefore);
  });
});
