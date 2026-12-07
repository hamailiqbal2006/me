import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToLocalDate,
  buildSessionCompletionRecord,
  computeRemainingSourceBoundaries,
  detectScheduleConflicts,
  evaluateWatchTick,
  formatSecondsClock,
  generateLearningSchedule,
  mergeWatchedIntervals,
  parseAndNormalizeYouTubeUrl,
  parseYouTubeTimestampParam,
  resolveLocalDateTimeToUtcIso,
  segmentOrderedVideos,
  segmentSingleVideo,
  SESSION_COMPLETION_THRESHOLD_PERCENT,
  summarizeSessionCoverage,
  sumMergedIntervalsSec,
  YT_PLAYER_STATE,
} from '../src/index.ts';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('URL parsing & validation', () => {
  it('parses standard watch URL with timestamp', () => {
    const res = parseAndNormalizeYouTubeUrl('https://www.youtube.com/watch?v=M7lc1UVf-VE&t=2m30s&si=ignore');
    assert.equal(res.valid, true);
    assert.equal(res.detectedKind, 'video');
    assert.equal(res.videoId, 'M7lc1UVf-VE');
    assert.equal(res.startTimestampSec, 150);
    assert.equal(res.canonicalUrl, 'https://www.youtube.com/watch?v=M7lc1UVf-VE');
    assert.equal(res.normalizedSourceKey, 'yt:video:M7lc1UVf-VE');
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

  it('rejects HTTP, unsupported hosts, credentials, and malformed query params', () => {
    assert.equal(parseAndNormalizeYouTubeUrl('http://www.youtube.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://evil.example.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://user:pass@www.youtube.com/watch?v=M7lc1UVf-VE').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://www.youtube.com/watch?v=bad').valid, false);
    assert.equal(parseAndNormalizeYouTubeUrl('https://www.youtube.com/playlist?list=bad').valid, false);
    assert.equal(parseYouTubeTimestampParam('1h2m3s'), 3723);
  });
});

describe('Segmentation engine', () => {
  it('partitions single long video with exact integer boundaries and no gaps/loss', () => {
    const sessions = segmentSingleVideo('M7lc1UVf-VE', 'YouTube Developers Live', 6500, 30);
    assert.equal(sessions.length, 4);
    assert.equal(sessions[0].segments[0].startSec, 0);
    assert.equal(sessions[0].segments[0].endSec, 1800);
    assert.equal(sessions[1].segments[0].startSec, 1800);
    assert.equal(sessions[1].segments[0].endSec, 3600);
    assert.equal(sessions[2].segments[0].startSec, 3600);
    assert.equal(sessions[2].segments[0].endSec, 5400);
    assert.equal(sessions[3].segments[0].startSec, 5400);
    assert.equal(sessions[3].segments[0].endSec, 6500);
    assert.equal(
      sessions.reduce((sum, s) => sum + s.totalDurationSec, 0),
      6500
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

  it('supports optional chapter-assisted snap within daily limits without inventing titles', () => {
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

  it('preserves exact total duration and boundary continuity across 40 seeded random courses', () => {
    const rng = mulberry32(42042);
    for (let run = 0; run < 40; run += 1) {
      const count = 1 + Math.floor(rng() * 5);
      const sources = [];
      let totalExpected = 0;
      for (let i = 0; i < count; i += 1) {
        const dur = 120 + Math.floor(rng() * 5000);
        const vid = `vid${String(run).padStart(2, '0')}${String(i).padStart(6, '0')}`;
        sources.push({
          sourceVideoId: `sv_${vid}`,
          videoId: vid,
          videoTitle: `Video ${i + 1}`,
          durationSec: dur,
          orderIndex: i,
        });
        totalExpected += dur;
      }
      const dailyMins = 10 + Math.floor(rng() * 60);
      const sessions = segmentOrderedVideos(sources, { dailyTargetMinutes: dailyMins });
      const totalActual = sessions.reduce((acc, s) => acc + s.totalDurationSec, 0);
      assert.equal(totalActual, totalExpected);
      for (const s of sessions) {
        assert.ok(s.totalDurationSec > 0);
        for (const seg of s.segments) {
          assert.ok(seg.endSec > seg.startSec);
          assert.equal(seg.durationSec, seg.endSec - seg.startSec);
        }
      }
    }
  });
});

describe('Calendar & DST-safe scheduler', () => {
  it('skips non-selected weekdays cleanly across leap day 2024-02-28 -> 2024-03-01', () => {
    assert.equal(addDaysToLocalDate('2024-02-28', 1), '2024-02-29');
    assert.equal(addDaysToLocalDate('2024-02-29', 1), '2024-03-01');

    const planned = segmentSingleVideo('M7lc1UVf-VE', 'Leap Course', 3600, 30);
    const plan = generateLearningSchedule(
      'course_1',
      'plan_1',
      planned,
      {
        selectedWeekdays: [1, 3, 5],
        preferredTimeLocal: '19:30',
        timezoneId: 'America/New_York',
        startDateLocal: '2024-02-28',
      },
      { dailyMinutes: 30 }
    );
    assert.equal(plan.sessions.length, 2);
    assert.equal(plan.sessions[0].scheduledDateLocal, '2024-02-28');
    assert.equal(plan.sessions[1].scheduledDateLocal, '2024-03-01');
  });

  it('preserves local wall-clock 09:00 across America/New_York spring DST shift', () => {
    const beforeDst = resolveLocalDateTimeToUtcIso('2026-03-07', '09:00', 'America/New_York');
    const afterDst = resolveLocalDateTimeToUtcIso('2026-03-08', '09:00', 'America/New_York');
    assert.equal(beforeDst, '2026-03-07T14:00:00.000Z');
    assert.equal(afterDst, '2026-03-08T13:00:00.000Z');
  });

  it('detects overlapping schedule conflicts cleanly', () => {
    const conflicts = detectScheduleConflicts(
      [
        {
          scheduledDateLocal: '2026-06-10',
          scheduledStartUtc: '2026-06-10T14:00:00.000Z',
          scheduledEndUtc: '2026-06-10T14:30:00.000Z',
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
    assert.equal(conflicts[0].conflictingTitle, 'Other Course Session');
  });
});

describe('Watched-interval tracker & anti-cheat completion rules', () => {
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

  it('rejects forward seek skips and pauses cleanly while recording valid 1.5x speed coverage without XP inflation', () => {
    const skip = evaluateWatchTick({
      previousPlayheadSec: 30,
      currentPlayheadSec: 600,
      deltaWallMs: 1000,
      playbackRate: 1,
      playerState: YT_PLAYER_STATE.PLAYING,
      segmentStartSec: 0,
      segmentEndSec: 900,
    });
    assert.equal(skip.classification, 'forward_seek_skipped');
    assert.equal(skip.intervalToRecord, null);
    assert.equal(skip.creditElapsedSec, 0);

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
      currentPlayheadSec: 115,
      deltaWallMs: 10000,
      playbackRate: 1.5,
      playerState: YT_PLAYER_STATE.PLAYING,
      segmentStartSec: 0,
      segmentEndSec: 900,
    });
    assert.equal(fast.classification, 'normal_playback');
    assert.deepEqual(fast.intervalToRecord, { startSec: 100, endSec: 115 });
    assert.equal(fast.creditElapsedSec, 10);
  });

  it('enforces >= 90% coverage across every segment in a session before completion', () => {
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

    const partial = summarizeSessionCoverage(segments, {
      seg_1: [{ startSec: 0, endSec: 600 }],
      seg_2: [{ startSec: 0, endSec: 200 }],
    });
    assert.equal(partial.isEligibleForCompletion, false);
    assert.ok(SESSION_COMPLETION_THRESHOLD_PERCENT === 90);
    assert.throws(() =>
      buildSessionCompletionRecord(
        'c_1',
        'sess_1',
        segments,
        { seg_1: [{ startSec: 0, endSec: 600 }], seg_2: [{ startSec: 0, endSec: 200 }] },
        800,
        '2026-06-10T14:30:00.000Z'
      )
    );

    const record = buildSessionCompletionRecord(
      'c_1',
      'sess_1',
      segments,
      {
        seg_1: [{ startSec: 0, endSec: 560 }],
        seg_2: [{ startSec: 0, endSec: 570 }],
      },
      900,
      '2026-06-10T14:30:00.000Z'
    );
    assert.equal(record.sourceCoveragePercent, 94);
    assert.equal(record.xpEligibleMinutes, 15);
    assert.equal(record.xpPendingEventId, 'learn_complete:sess_1');
  });
});
