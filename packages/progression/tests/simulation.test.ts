import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runSyntheticProgressionSimulation } from '../src/index.ts';

describe('Synthetic User Cohort Simulation (>= 10,000 profiles)', () => {
  it('simulates 10,500 deterministic user histories (30d..5y) with 0 ledger parity mismatches and valid bounds', () => {
    const report = runSyntheticProgressionSimulation(10_500, 2026021);

    assert.equal(report.totalProfiles, 10_500);
    assert.equal(report.seed, 2026021);
    assert.equal(report.ledgerParityMismatches, 0, 'Simulator fast-path diverged from ProgressionLedger');
    assert.ok(report.ledgerParitySampleCount >= 300);

    // Zero invariant breaches & strict farming audit conservation across all 10,500 profiles * 1,825 days
    assert.ok(report.balancingDiagnostics.farmingBlockedFractionPercent > 35);
    assert.equal(report.farmingAudit.acceptedExploitationXp, 0);
    assert.equal(
      report.farmingAudit.totalRejectedPolicyXp,
      report.farmingAudit.preventedByCategoryCapsXp +
        report.farmingAudit.preventedByGlobalDailyCapXp +
        report.farmingAudit.preventedByDuplicateDetectionXp +
        report.farmingAudit.preventedByOverlapDetectionXp +
        report.farmingAudit.preventedByEligibilityRulesXp
    );
    assert.equal(
      report.farmingAudit.totalAttemptedXp,
      report.farmingAudit.totalRejectedPolicyXp + report.farmingAudit.totalAcceptedPolicyXp
    );
    assert.ok(report.balancingDiagnostics.demotionRatePercent > 0);
    assert.ok(report.balancingDiagnostics.recoveryAfterDemotionRatePercent > 0);
    assert.ok(report.balancingDiagnostics.trappedLowAt1yPercent < 5);
    assert.ok(report.benchmarkResults.yearsToLevel100 > 2.5);
    assert.equal(report.horizons.length, 6);

    console.log('[PHASE-02.1 SIM REPORT]', JSON.stringify(report, null, 2));
  });
});
