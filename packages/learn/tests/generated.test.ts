import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthoritativeLearningPlan,
  maxAllowedMissingSeconds,
  mergeWatchedIntervals,
  segmentOrderedVideos,
  summarizeSessionCoverage,
  sumMergedIntervalsSec,
  validateSegmentationInvariants,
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

describe('Phase 03.1.1 — 10,500 Generated Property Tests', () => {
  it('validates 5,000 randomized single-video and multi-video segmentation plans (exact sums & contiguous bounds)', () => {
    const rng = mulberry32(311001);
    for (let i = 0; i < 5000; i += 1) {
      const videoCount = 1 + Math.floor(rng() * 6);
      const sources = [];
      let totalExpected = 0;
      for (let v = 0; v < videoCount; v += 1) {
        const dur = v === 0 && i % 100 === 0 ? 99112 : 60 + Math.floor(rng() * 14400);
        sources.push({
          sourceVideoId: `sv_${i}_${v}`,
          videoId: `vid${String(i).padStart(4, '0').slice(-4)}${String(v).padStart(4, '0')}`,
          videoTitle: `Video ${v + 1}`,
          durationSec: dur,
          orderIndex: v,
        });
        totalExpected += dur;
      }
      const dailyMins = 10 + Math.floor(rng() * 170);
      const sessions = segmentOrderedVideos(sources, { dailyTargetMinutes: dailyMins });
      validateSegmentationInvariants(sources, sessions);
      const actualSum = sessions.reduce((acc, s) => acc + s.totalDurationSec, 0);
      assert.equal(actualSum, totalExpected);
      for (const s of sessions) {
        assert.ok(s.segments.length >= 1);
        assert.ok(s.totalDurationSec > 0);
      }
    }
  });

  it('validates 3,000 randomized Mode A & Mode B authoritative scheduling configurations', () => {
    const rng = mulberry32(311002);
    const weekdayPresets = [
      [0, 1, 2, 3, 4, 5, 6] as const,
      [1, 3, 5] as const,
      [1, 2, 3, 4, 5] as const,
      [0, 6] as const,
    ];
    for (let i = 0; i < 3000; i += 1) {
      const dur = 900 + Math.floor(rng() * 110000);
      const sources = [
        {
          sourceVideoId: `sv_sched_${i}`,
          videoId: `vsd${String(i).padStart(8, '0')}`,
          videoTitle: `Scheduled Course ${i}`,
          durationSec: dur,
          orderIndex: 0,
        },
      ];
      const mode = i % 2 === 0 ? 'fixed_duration' : 'target_deadline';
      const weekdays = weekdayPresets[i % weekdayPresets.length];
      // Use comfortable multi-month horizon starting 2026-12-08 so target_deadline is always feasible
      const monthOffset = Math.floor(rng() * 4);
      const day = 1 + Math.floor(rng() * 28);
      const targetYear = 2027;
      const targetMonth = String(2 + monthOffset).padStart(2, '0');
      const targetEndDate = `${targetYear}-${targetMonth}-${String(day).padStart(2, '0')}`;
      const fixedMins = 30 + Math.floor(rng() * 105);

      const plan = buildAuthoritativeLearningPlan({
        courseId: `c_${i}`,
        planId: `p_${i}`,
        sources,
        dailyMinutes: fixedMins,
        nowLocalDate: '2026-12-08',
        config: {
          schedulingMode: mode,
          selectedWeekdays: weekdays,
          preferredTimeLocal: '10:00',
          timezoneId: 'UTC',
          startDateLocal: '2026-12-08',
          targetCompletionDateLocal: mode === 'target_deadline' ? targetEndDate : undefined,
        },
      });

      assert.equal(
        plan.sessions.reduce((acc, s) => acc + s.totalDurationSec, 0),
        dur
      );
      if (mode === 'fixed_duration') {
        assert.equal(plan.dailyMinutes, fixedMins);
      } else if (plan.deadlineAnalysis) {
        const expectedMinFloor = dur >= 1800 ? 30 : 1;
        const expectedPace = Math.max(
          expectedMinFloor,
          Math.ceil(Math.ceil(dur / plan.deadlineAnalysis.eligibleStudyDatesCount) / 60)
        );
        assert.equal(plan.dailyMinutes, expectedPace);
        assert.ok(plan.estimatedCompletionDateLocal <= targetEndDate);
      }
      assert.ok(plan.configHash.startsWith('cfg_'));
    }
  });

  it('validates 2,500 randomized interval-merge and strict anti-cheat coverage cases (10,500 total)', () => {
    const rng = mulberry32(311003);
    for (let i = 0; i < 2500; i += 1) {
      const segLen = 60 + Math.floor(rng() * 3540);
      const seg = {
        id: `seg_gen_${i}`,
        orderIndex: 0,
        sourceVideoId: `sv_${i}`,
        videoId: 'M7lc1UVf-VE',
        videoTitle: 'Coverage Test',
        startSec: 100,
        endSec: 100 + segLen,
        durationSec: segLen,
        sourcePosition: { kind: 'video_seconds' as const, videoId: 'M7lc1UVf-VE', positionSec: 100 },
      };

      const pieces = 2 + Math.floor(rng() * 5);
      const raw = [];
      for (let p = 0; p < pieces; p += 1) {
        const a = 100 + Math.floor(rng() * segLen);
        const b = Math.min(100 + segLen, a + Math.floor(rng() * (segLen * 0.7)));
        raw.push({ startSec: a, endSec: b });
      }
      const merged = mergeWatchedIntervals(raw, seg.startSec, seg.endSec);
      const uniqueSec = Math.min(segLen, Math.round(sumMergedIntervalsSec(merged)));
      assert.ok(uniqueSec >= 0 && uniqueSec <= segLen);

      const summary = summarizeSessionCoverage([seg], { [seg.id]: merged });
      const allowed = maxAllowedMissingSeconds(segLen);
      assert.equal(summary.totalMissingSec, segLen - uniqueSec);
      assert.equal(
        summary.isEligibleForCompletion,
        uniqueSec > 0 && segLen - uniqueSec <= allowed
      );
    }
  });
});
