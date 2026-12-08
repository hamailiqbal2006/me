import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { LearningCourseAggregate } from '@me/contracts';
import {
  addDaysToLocalDate,
  analyzeDeadlineFeasibility,
  auditCourseIntegrity,
  buildAuthoritativeLearningPlan,
  buildSessionCompletionRecord,
  computePlanConfigHash,
  computeRemainingSourceBoundaries,
  countInclusiveStudyDates,
  createInitialImportContext,
  detectScheduleConflicts,
  evaluateWatchTick,
  formatDisplayDate,
  formatHumanDuration,
  formatSecondsClock,
  isAllowedImportTransition,
  MAX_VALID_POLL_GAP_MS,
  maxAllowedMissingSeconds,
  mergeWatchedIntervals,
  normalizePlayerDurationSeconds,
  parseAndNormalizeYouTubeUrl,
  parseManualHmsDuration,
  parseYouTubeTimestampParam,
  PRACTICAL_DAILY_WARNING_MINUTES,
  resolveLocalDateTimeToUtcIso,
  segmentOrderedVideos,
  segmentSingleVideo,
  summarizeSessionCoverage,
  sumMergedIntervalsSec,
  transitionImportState,
  validateSegmentationInvariants,
  YT_PLAYER_STATE,
} from '../src/index.ts';

describe('URL parsing, security allowlist & validation', () => {
  it('parses standard watch URL with timestamp', () => {
    const res = parseAndNormalizeYouTubeUrl('https://www.youtube.com/watch?v=M7lc1UVf-VE&t=2m30s&si=ignore');
    assert.equal(res.valid, true);
    assert.equal(res.detectedKind, 'video');
    assert.equal(res.videoId, 'M7lc1UVf-VE');
    assert.equal(res.startTimestampSec, 150);
    assert.equal(res.canonicalUrl, 'https://www.youtube.com/watch?v=M7lc1UVf-VE');
    assert.equal(res.normalizedSourceKey, 'yt:video:M7lc1UVf-VE');
  });

  it('parses regression course URL e5ExoaAJtxc accurately', () => {
    const res = parseAndNormalizeYouTubeUrl('https://www.youtube.com/watch?v=e5ExoaAJtxc');
    assert.equal(res.valid, true);
    assert.equal(res.detectedKind, 'video');
    assert.equal(res.videoId, 'e5ExoaAJtxc');
    assert.equal(res.canonicalUrl, 'https://www.youtube.com/watch?v=e5ExoaAJtxc');
  });

  it('parses youtu.be shortlinks, shorts, and live URLs', () => {
    const s1 = parseAndNormalizeYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=45');
    assert.equal(s1.valid, true);
    assert.equal(s1.videoId, 'dQw4w9WgXcQ');
    assert.equal(s1.startTimestampSec, 45);

    const s2 = parseAndNormalizeYouTubeUrl('https://www.youtube.com/shorts/abcdefghijk');
    assert.equal(s2.valid, true);
    assert.equal(s2.videoId, 'abcdefghijk');

    const s3 = parseAndNormalizeYouTubeUrl('https://www.youtube.com/live/12345678901');
    assert.equal(s3.valid, true);
    assert.equal(s3.videoId, '12345678901');
  });

  it('parses standalone playlist and video+playlist URLs cleanly', () => {
    const pl = parseAndNormalizeYouTubeUrl('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
    assert.equal(pl.valid, true);
    assert.equal(pl.detectedKind, 'playlist');
    assert.equal(pl.playlistId, 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
    assert.equal(pl.canonicalUrl, 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');

    const combo = parseAndNormalizeYouTubeUrl(
      'https://www.youtube.com/watch?v=M7lc1UVf-VE&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'
    );
    assert.equal(combo.valid, true);
    assert.equal(combo.detectedKind, 'video_with_playlist');
    assert.equal(combo.videoId, 'M7lc1UVf-VE');
    assert.equal(combo.playlistId, 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
    assert.equal(combo.normalizedSourceKey, 'yt:playlist:PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
  });

  it('rejects HTTP, unsupported hosts, punycode lookalikes, credentials, and malformed query params', () => {
    assert.equal(parseAndNormalizeYouTubeUrl('http://www.youtube.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://evil.example.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://www.y0utube.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://www.yоutube.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://user:pass@www.youtube.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://www.youtube.com/watch?v=bad').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://www.youtube.com/playlist?list=bad').valid, false);
    assert.equal(parseYouTubeTimestampParam('1h2m3s'), 3723);
  });
});

describe('Metadata verification state machine & integrity audit', () => {
  it('enforces valid import state transitions and stale-request protection', () => {
    const initial = createInitialImportContext();
    assert.equal(initial.state, 'IDLE');
    assert.equal(isAllowedImportTransition('IDLE', 'VALIDATING_URL'), true);
    assert.equal(isAllowedImportTransition('IDLE', 'VERIFIED'), false);
    assert.equal(isAllowedImportTransition('FETCHING_METADATA', 'PROVISIONAL'), false);

    let ctx = transitionImportState(initial, {
      type: 'URL_CHANGED',
      urlInput: 'https://www.youtube.com/watch?v=e5ExoaAJtxc',
      nextRequestId: 1,
    });
    ctx = transitionImportState(ctx, { type: 'BEGIN_VALIDATE', requestId: 1 });
    ctx = transitionImportState(ctx, {
      type: 'BEGIN_FETCH',
      requestId: 1,
      canonicalUrl: 'https://www.youtube.com/watch?v=e5ExoaAJtxc',
    });
    ctx = transitionImportState(ctx, {
      type: 'METADATA_RECEIVED',
      requestId: 1,
      metadata: {
        provider: 'youtube_oembed',
        sourceKind: 'youtube_video',
        canonicalUrl: 'https://www.youtube.com/watch?v=e5ExoaAJtxc',
        normalizedSourceKey: 'yt:video:e5ExoaAJtxc',
        title: 'Learn AI From Zero in 2027',
        channelName: 'Kamran AI Insights',
        totalDurationSec: 0,
        missingDurationVideosCount: 1,
        unavailableVideosCount: 0,
        apiKeyConfigured: false,
        requiresPlayerVerification: true,
        requiresManualFallback: false,
        videos: [
          {
            id: 'sv1',
            videoId: 'e5ExoaAJtxc',
            title: 'Learn AI From Zero in 2027',
            durationSec: 0,
            durationSource: 'youtube_oembed',
            availability: 'available',
            orderIndex: 0,
          },
        ],
      },
    });
    assert.equal(ctx.state, 'WAITING_FOR_PLAYER');

    // Stale callback with mismatched requestId must be ignored safely
    const afterStale = transitionImportState(ctx, {
      type: 'PLAYER_DURATION_RESOLVED',
      requestId: 999,
      videoId: 'e5ExoaAJtxc',
      durationSec: 1,
    });
    assert.equal(afterStale.state, 'WAITING_FOR_PLAYER');

    ctx = transitionImportState(ctx, {
      type: 'PLAYER_DURATION_RESOLVED',
      requestId: 1,
      videoId: 'e5ExoaAJtxc',
      durationSec: 99112,
    });
    assert.equal(ctx.state, 'VERIFIED');
    assert.equal(ctx.verifiedVideos[0].durationSec, 99112);
    assert.equal(ctx.metadata?.provider, 'youtube_player');
  });

  it('normalizes player duration and manual HMS helper accurately', () => {
    assert.equal(normalizePlayerDurationSeconds(99112.4), 99112);
    assert.equal(normalizePlayerDurationSeconds(0), null);
    assert.equal(normalizePlayerDurationSeconds(-5), null);
    assert.equal(normalizePlayerDurationSeconds(Number.NaN), null);
    assert.equal(parseManualHmsDuration('27:31:52'), 99112);
    assert.equal(parseManualHmsDuration('00:00:00'), null);
    assert.equal(parseManualHmsDuration('00:75:00'), null);
  });

  it('flags corrupted or provisional courses via auditCourseIntegrity without dropping legitimate courses', () => {
    const baseCourse: LearningCourseAggregate = {
      id: 'c_bad',
      title: 'Learn AI From Zero in 2027',
      sourceKind: 'youtube_video',
      sourceUrl: 'https://www.youtube.com/watch?v=e5ExoaAJtxc',
      normalizedSourceKey: 'yt:video:e5ExoaAJtxc',
      channelName: 'Kamran AI Insights',
      status: 'active',
      totalDurationSec: 1,
      metadataProvider: 'manual',
      metadataVerificationState: 'provisional',
      integrityStatus: 'repair_required',
      schedulingMode: 'fixed_duration',
      planVersion: 1,
      policyVersion: '2026.03.1.1',
      dailyTargetMinutes: 30,
      preferredStartTimeLocal: '19:30',
      selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
      startDateLocal: '2026-12-08',
      timezoneId: 'UTC',
      completedSessionsCount: 0,
      totalSessionsCount: 1,
      verifiedCoveredSec: 0,
      completionPercent: 0,
      createdAtUtc: '2026-12-08T00:00:00.000Z',
      updatedAtUtc: '2026-12-08T00:00:00.000Z',
      checkpoints: {},
      notes: [],
      videos: [
        {
          id: 'sv1',
          videoId: 'e5ExoaAJtxc',
          title: 'Learn AI',
          durationSec: 1,
          durationSource: 'manual',
          availability: 'available',
          orderIndex: 0,
        },
      ],
      sessions: [
        {
          id: 's_1',
          courseId: 'c_bad',
          planId: 'p_1',
          sessionNumber: 1,
          title: 'Session 01',
          scheduledDateLocal: '2026-12-08',
          scheduledStartUtc: '2026-12-08T14:00:00.000Z',
          scheduledEndUtc: '2026-12-08T14:00:01.000Z',
          timezoneId: 'UTC',
          totalDurationSec: 1,
          actualElapsedSec: 1,
          verifiedCoverageSec: 1,
          coveragePercent: 100,
          state: 'completed',
          assessmentStatus: 'not_implemented',
          segments: [
            {
              id: 'seg_1',
              orderIndex: 0,
              sourceVideoId: 'sv1',
              videoId: 'e5ExoaAJtxc',
              videoTitle: 'Learn AI',
              startSec: 0,
              endSec: 1,
              durationSec: 1,
              sourcePosition: { kind: 'video_seconds', videoId: 'e5ExoaAJtxc', positionSec: 0 },
            },
          ],
        },
      ],
    };

    const corruptedFindings = auditCourseIntegrity(baseCourse, { e5ExoaAJtxc: 99112 });
    assert.ok(corruptedFindings.some((f) => f.code === 'DURATION_MISMATCH'));
    assert.ok(corruptedFindings.some((f) => f.code === 'PROVISIONAL_UNVERIFIED'));

    const repairedCourse: LearningCourseAggregate = {
      ...baseCourse,
      id: 'c_good',
      totalDurationSec: 99112,
      metadataProvider: 'youtube_player',
      metadataVerificationState: 'verified',
      integrityStatus: 'ok',
      totalSessionsCount: 2,
      videos: [{ ...baseCourse.videos[0], durationSec: 99112, durationSource: 'youtube_player' }],
      sessions: [
        {
          ...baseCourse.sessions[0],
          courseId: 'c_good',
          state: 'ready',
          totalDurationSec: 1800,
          actualElapsedSec: 0,
          verifiedCoverageSec: 0,
          coveragePercent: 0,
          segments: [{ ...baseCourse.sessions[0].segments[0], endSec: 1800, durationSec: 1800 }],
        },
        {
          ...baseCourse.sessions[0],
          id: 's_2',
          courseId: 'c_good',
          sessionNumber: 2,
          state: 'upcoming',
          totalDurationSec: 97312,
          actualElapsedSec: 0,
          verifiedCoverageSec: 0,
          coveragePercent: 0,
          segments: [
            {
              ...baseCourse.sessions[0].segments[0],
              id: 'seg_2',
              startSec: 1800,
              endSec: 99112,
              durationSec: 97312,
            },
          ],
        },
      ],
    };
    const validFindings = auditCourseIntegrity(repairedCourse, { e5ExoaAJtxc: 99112 });
    assert.equal(validFindings.length, 0);
  });
});

describe('Segmentation engine & human formatting', () => {
  it('partitions regression course 99112s (27h 31m 52s) at 30m/day into 56 exact sessions', () => {
    assert.equal(formatHumanDuration(99112), '27h 31m 52s');
    const sessions = segmentSingleVideo('e5ExoaAJtxc', 'Learn AI From Zero in 2027', 99112, 30);
    assert.equal(sessions.length, 56);
    assert.equal(sessions[0].totalDurationSec, 1800);
    assert.equal(sessions[54].totalDurationSec, 1800);
    assert.equal(sessions[55].totalDurationSec, 112);
    assert.equal(sessions[55].segments[0].startSec, 99000);
    assert.equal(sessions[55].segments[0].endSec, 99112);

    validateSegmentationInvariants(
      [{ sourceVideoId: 'src_e5ExoaAJtxc', videoId: 'e5ExoaAJtxc', videoTitle: 'Learn AI', durationSec: 99112, orderIndex: 0 }],
      sessions
    );
  });

  it('keeps multi-video playlist ordered across cross-video boundaries cleanly', () => {
    const sessions = segmentOrderedVideos(
      [
        { sourceVideoId: 'sv1', videoId: 'vid00000001', videoTitle: 'Part 1', durationSec: 1000, orderIndex: 0 },
        { sourceVideoId: 'sv2', videoId: 'vid00000002', videoTitle: 'Part 2', durationSec: 1400, orderIndex: 1 },
        { sourceVideoId: 'sv3', videoId: 'vid00000003', videoTitle: 'Part 3', durationSec: 500, orderIndex: 2 },
      ],
      { dailyTargetMinutes: 25 }
    );
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].segments.length, 2);
    assert.equal(sessions[0].segments[0].videoId, 'vid00000001');
    assert.equal(sessions[0].segments[1].videoId, 'vid00000002');
    assert.equal(sessions[0].segments[1].endSec, 500);
    assert.equal(sessions[1].segments.length, 2);
    assert.equal(sessions[1].segments[0].startSec, 500);
    assert.equal(sessions[1].segments[0].endSec, 1400);
    assert.equal(sessions[1].segments[1].endSec, 500);
    assert.equal(
      sessions.reduce((sum, s) => sum + s.totalDurationSec, 0),
      2900
    );
  });

  it('supports optional chapter-assisted snap without losing total seconds', () => {
    const sessions = segmentSingleVideo('vidchap0001', 'Chapters Course', 2500, 30, {
      preferChapterBoundaries: true,
      chapters: [
        { title: 'Intro', startSec: 0, endSec: 600 },
        { title: 'Deep Dive', startSec: 600, endSec: 1550 },
        { title: 'Wrap Up', startSec: 1550, endSec: 2500 },
      ],
    });
    assert.equal(sessions[0].segments[0].endSec, 1550);
    assert.equal(sessions[0].segments[0].chapterLabel, 'Intro');
    assert.equal(sessions[1].segments[0].startSec, 1550);
    assert.equal(sessions[1].segments[0].endSec, 2500);
  });

  it('computes uncompleted remaining boundaries cleanly for schedule regeneration', () => {
    const completed = segmentOrderedVideos(
      [
        { sourceVideoId: 'sv1', videoId: 'vid00000001', videoTitle: 'Part 1', durationSec: 1000, orderIndex: 0 },
        { sourceVideoId: 'sv2', videoId: 'vid00000002', videoTitle: 'Part 2', durationSec: 300, orderIndex: 1 },
      ],
      { dailyTargetMinutes: 30 }
    );
    const remaining = computeRemainingSourceBoundaries(
      [
        { sourceVideoId: 'sv1', videoId: 'vid00000001', videoTitle: 'Part 1', durationSec: 1000, orderIndex: 0 },
        { sourceVideoId: 'sv2', videoId: 'vid00000002', videoTitle: 'Part 2', durationSec: 1200, orderIndex: 1 },
      ],
      completed
    );
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].videoId, 'vid00000002');
    assert.equal(remaining[0].startOffsetSec, 300);
    assert.equal(formatSecondsClock(3661), '01:01:01');
  });
});

describe('Authoritative two-mode scheduler & DST/deadline safety', () => {
  it('formats unambiguous display dates (8 Dec 2026)', () => {
    assert.equal(formatDisplayDate('2026-12-08'), '8 Dec 2026');
    assert.equal(addDaysToLocalDate('2024-02-28', 1), '2024-02-29');
    assert.equal(addDaysToLocalDate('2024-02-29', 1), '2024-03-01');
  });

  it('Mode A (fixed_duration) never mutates user daily duration when optional target date is earlier', () => {
    const sources = [
      { sourceVideoId: 'sv1', videoId: 'e5ExoaAJtxc', videoTitle: 'Learn AI', durationSec: 99112, orderIndex: 0 },
    ];
    const plan = buildAuthoritativeLearningPlan({
      courseId: 'c_mode_a',
      planId: 'p_mode_a',
      sources,
      dailyMinutes: 30,
      nowLocalDate: '2026-12-08',
      config: {
        schedulingMode: 'fixed_duration',
        selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
        preferredTimeLocal: '19:30',
        timezoneId: 'UTC',
        startDateLocal: '2026-12-08',
        targetCompletionDateLocal: '2026-12-20',
      },
    });
    assert.equal(plan.dailyMinutes, 30);
    assert.equal(plan.sessions.length, 56);
    assert.equal(plan.exceedsTargetDeadline, true);
    assert.equal(plan.deadlineAnalysis?.eligibleStudyDatesCount, 13);
    assert.equal(plan.deadlineAnalysis?.requiredDailyMinutes, Math.ceil(99112 / (13 * 60)));
    assert.ok(plan.conflicts.some((c) => c.kind === 'past_deadline'));
  });

  it('Mode B (target_deadline) computes exact ceil(D/A) pace and flags >240m warning', () => {
    const sources = [
      { sourceVideoId: 'sv1', videoId: 'e5ExoaAJtxc', videoTitle: 'Learn AI', durationSec: 99112, orderIndex: 0 },
    ];
    const analysis = analyzeDeadlineFeasibility({
      totalDurationSec: 99112,
      startDateLocal: '2026-12-08',
      targetDateLocal: '2026-12-12',
      selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
      preferredTimeLocal: '18:00',
      timezoneId: 'UTC',
    });
    assert.equal(analysis.eligibleStudyDatesCount, 5);
    assert.equal(analysis.requiredDailyMinutes, 331);
    assert.equal(analysis.exceedsPracticalWarning, true);
    assert.ok(analysis.requiredDailyMinutes > PRACTICAL_DAILY_WARNING_MINUTES);

    const plan = buildAuthoritativeLearningPlan({
      courseId: 'c_mode_b',
      planId: 'p_mode_b',
      sources,
      dailyMinutes: 30,
      nowLocalDate: '2026-12-08',
      config: {
        schedulingMode: 'target_deadline',
        selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
        preferredTimeLocal: '18:00',
        timezoneId: 'UTC',
        startDateLocal: '2026-12-08',
        targetCompletionDateLocal: '2026-12-12',
      },
    });
    assert.equal(plan.dailyMinutes, 331);
    assert.ok(plan.sessions.length <= 5);
    assert.ok(plan.estimatedCompletionDateLocal <= '2026-12-12');
    assert.equal(
      plan.sessions.reduce((sum, s) => sum + s.totalDurationSec, 0),
      99112
    );
  });

  it('counts study days across selected weekdays accurately and preserves DST wall clock', () => {
    const dates = countInclusiveStudyDates('2026-12-07', '2026-12-13', [1, 3, 5]);
    assert.equal(dates.length, 3);
    const beforeDst = resolveLocalDateTimeToUtcIso('2026-03-07', '09:00', 'America/New_York');
    const afterDst = resolveLocalDateTimeToUtcIso('2026-03-08', '09:00', 'America/New_York');
    assert.equal(beforeDst, '2026-03-07T14:00:00.000Z');
    assert.equal(afterDst, '2026-03-08T13:00:00.000Z');
  });

  it('detects overlapping schedule conflicts and computes stable config hashes', () => {
    const conflicts = detectScheduleConflicts(
      [
        {
          scheduledDateLocal: '2026-06-10',
          scheduledStartUtc: '2026-06-10T14:00:00.000Z',
          scheduledEndUtc: '2026-06-10T14:30:00.000Z',
          timezoneId: 'UTC',
        },
      ],
      [
        {
          courseId: 'course_other',
          title: 'Other Course Session',
          startUtc: '2026-06-10T14:15:00.000Z',
          endUtc: '2026-06-10T14:45:00.000Z',
        },
      ]
    );
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].kind, 'course_overlap');
    assert.equal(conflicts[0].conflictingTitle, 'Other Course Session');

    const sources = [
      { sourceVideoId: 'sv1', videoId: 'e5ExoaAJtxc', videoTitle: 'Learn AI', durationSec: 99112, orderIndex: 0 },
    ];
    const hashA = computePlanConfigHash({
      sources,
      schedulingMode: 'fixed_duration',
      dailyMinutes: 30,
      selectedWeekdays: [5, 1, 3],
      preferredTimeLocal: '19:30',
      timezoneId: 'UTC',
      startDateLocal: '2026-12-08',
    });
    const hashB = computePlanConfigHash({
      sources,
      schedulingMode: 'fixed_duration',
      dailyMinutes: 30,
      selectedWeekdays: [1, 3, 5],
      preferredTimeLocal: '19:30',
      timezoneId: 'UTC',
      startDateLocal: '2026-12-08',
    });
    assert.equal(hashA, hashB);
  });
});

describe('Strict anti-cheat watch tracker & completion rules', () => {
  it('merges overlapping intervals so re-watching never inflates unique coverage', () => {
    const merged = mergeWatchedIntervals(
      [
        { startSec: 0, endSec: 300 },
        { startSec: 120, endSec: 450 },
        { startSec: 600, endSec: 700 },
      ],
      0,
      1000
    );
    assert.equal(merged.length, 2);
    assert.equal(sumMergedIntervalsSec(merged), 550);
  });

  it('rejects forward seeks, excessive poll gaps, speed changes without baseline reset, and paused/buffering ticks', () => {
    const skip = evaluateWatchTick({
      previousPlayheadSec: 30,
      currentPlayheadSec: 600,
      deltaWallMs: 1000,
      playbackRate: 1,
      previousPlaybackRate: 1,
      playerState: YT_PLAYER_STATE.PLAYING,
      segmentStartSec: 0,
      segmentEndSec: 900,
    });
    assert.equal(skip.classification, 'forward_seek_skipped');
    assert.equal(skip.intervalToRecord, null);
    assert.equal(skip.shouldResetBaseline, true);

    const rateFlip = evaluateWatchTick({
      previousPlayheadSec: 100,
      currentPlayheadSec: 104,
      deltaWallMs: 2000,
      playbackRate: 2,
      previousPlaybackRate: 1,
      playerState: YT_PLAYER_STATE.PLAYING,
      segmentStartSec: 0,
      segmentEndSec: 900,
    });
    assert.equal(rateFlip.classification, 'rate_changed');
    assert.equal(rateFlip.intervalToRecord, null);
    assert.equal(rateFlip.shouldResetBaseline, true);

    const gap = evaluateWatchTick({
      previousPlayheadSec: 100,
      currentPlayheadSec: 110,
      deltaWallMs: MAX_VALID_POLL_GAP_MS + 1000,
      playbackRate: 1,
      previousPlaybackRate: 1,
      playerState: YT_PLAYER_STATE.PLAYING,
      segmentStartSec: 0,
      segmentEndSec: 900,
    });
    assert.equal(gap.classification, 'gap_interrupted');
    assert.equal(gap.intervalToRecord, null);
    assert.equal(gap.shouldResetBaseline, true);

    const paused = evaluateWatchTick({
      previousPlayheadSec: 30,
      currentPlayheadSec: 32,
      deltaWallMs: 2000,
      playbackRate: 1,
      playerState: YT_PLAYER_STATE.PAUSED,
      segmentStartSec: 0,
      segmentEndSec: 900,
    });
    assert.equal(paused.classification, 'paused_or_idle');
    assert.equal(paused.intervalToRecord, null);

    const fast = evaluateWatchTick({
      previousPlayheadSec: 100,
      currentPlayheadSec: 103,
      deltaWallMs: 2000,
      playbackRate: 1.5,
      previousPlaybackRate: 1.5,
      playerState: YT_PLAYER_STATE.PLAYING,
      segmentStartSec: 0,
      segmentEndSec: 900,
    });
    assert.equal(fast.classification, 'normal_playback');
    assert.deepEqual(fast.intervalToRecord, { startSec: 100, endSec: 103 });
    assert.equal(fast.creditElapsedSec, 2);
  });

  it('blocks 0%, 90%, and >2s missing coverage, unlocks strictly at tolerance, and prevents <60s XP inflation', () => {
    const segments = [
      {
        id: 'seg_1',
        orderIndex: 0,
        sourceVideoId: 'sv1',
        videoId: 'vid00000001',
        videoTitle: 'Part 1',
        startSec: 0,
        endSec: 600,
        durationSec: 600,
        sourcePosition: { kind: 'video_seconds' as const, videoId: 'vid00000001', positionSec: 0 },
      },
      {
        id: 'seg_2',
        orderIndex: 1,
        sourceVideoId: 'sv2',
        videoId: 'vid00000002',
        videoTitle: 'Part 2',
        startSec: 0,
        endSec: 600,
        durationSec: 600,
        sourcePosition: { kind: 'video_seconds' as const, videoId: 'vid00000002', positionSec: 0 },
      },
    ];

    assert.equal(maxAllowedMissingSeconds(600), 2);
    assert.equal(maxAllowedMissingSeconds(45), 0);

    // 90% coverage MUST BE BLOCKED now (no early 90% loophole)
    const ninetyPct = summarizeSessionCoverage(segments, {
      seg_1: [{ startSec: 0, endSec: 540 }],
      seg_2: [{ startSec: 0, endSec: 540 }],
    });
    assert.equal(ninetyPct.isEligibleForCompletion, false);
    assert.equal(ninetyPct.totalMissingSec, 120);

    // 597s watched of 600s -> missing 3s > allowed 2s -> blocked
    const justShort = summarizeSessionCoverage(segments, {
      seg_1: [{ startSec: 0, endSec: 597 }],
      seg_2: [{ startSec: 0, endSec: 600 }],
    });
    assert.equal(justShort.isEligibleForCompletion, false);
    assert.throws(() =>
      buildSessionCompletionRecord(
        'c_1',
        'sess_1',
        segments,
        { seg_1: [{ startSec: 0, endSec: 597 }], seg_2: [{ startSec: 0, endSec: 600 }] },
        1197,
        '2026-06-10T14:30:00.000Z'
      )
    );

    // Within 2s tolerance across 1200s session (599s + 599s = 1198s) -> eligible!
    const record = buildSessionCompletionRecord(
      'c_1',
      'sess_1',
      segments,
      {
        seg_1: [{ startSec: 0, endSec: 599 }],
        seg_2: [{ startSec: 0, endSec: 599 }],
      },
      1198,
      '2026-06-10T14:30:00.000Z'
    );
    assert.equal(record.sourceCoveragePercent, 100);
    assert.equal(record.xpEligibleMinutes, 19);
    assert.equal(record.xpPendingEventId, 'learn_complete:sess_1');
    assert.equal(record.xpSyncState, 'pending_progression_persistence');

    // Micro sub-60s segment must yield 0 xpEligibleMinutes (no 1-second XP exploit!)
    const microRecord = buildSessionCompletionRecord(
      'c_1',
      'sess_micro',
      [
        {
          id: 'seg_micro',
          orderIndex: 0,
          sourceVideoId: 'sv_m',
          videoId: 'vid00000009',
          videoTitle: 'Outro',
          startSec: 0,
          endSec: 45,
          durationSec: 45,
          sourcePosition: { kind: 'video_seconds', videoId: 'vid00000009', positionSec: 0 },
        },
      ],
      { seg_micro: [{ startSec: 0, endSec: 45 }] },
      45,
      '2026-06-10T14:35:00.000Z'
    );
    assert.equal(microRecord.xpEligibleMinutes, 0);
  });
});
