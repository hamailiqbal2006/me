import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RANK_PRESENTATION_ORDER,
  RANK_PRESENTATION_TOKENS,
  getRankPresentationToken,
} from '../src/tokens/rankIdentity.ts';

describe('Canonical Vibrant Rank Identity Colour Tokens (Phase 02.1.1)', () => {
  it('enforces exact canonical primary accents, dark supporting surfaces, and highlights for all 6 tiers', () => {
    const expected = [
      {
        id: 'origin',
        tierIndex: 1,
        name: 'Origin',
        levelRangeLabel: 'Levels 01–09',
        identityName: 'Ion Cyan',
        primaryAccent: '#40C9FF',
        darkSupportingSurface: '#142D38',
        highlight: '#B5EEFF',
      },
      {
        id: 'motion',
        tierIndex: 2,
        name: 'Motion',
        levelRangeLabel: 'Levels 10–19',
        identityName: 'Solar Orange',
        primaryAccent: '#FF783E',
        darkSupportingSurface: '#37251C',
        highlight: '#FFBA91',
      },
      {
        id: 'discipline',
        tierIndex: 3,
        name: 'Discipline',
        levelRangeLabel: 'Levels 20–34',
        identityName: 'Emerald',
        primaryAccent: '#46E89A',
        darkSupportingSurface: '#173429',
        highlight: '#B2FFD5',
      },
      {
        id: 'ascent',
        tierIndex: 4,
        name: 'Ascent',
        levelRangeLabel: 'Levels 35–49',
        identityName: 'Radiant Gold',
        primaryAccent: '#FFD15C',
        darkSupportingSurface: '#382F19',
        highlight: '#FFF0B0',
      },
      {
        id: 'mastery',
        tierIndex: 5,
        name: 'Mastery',
        levelRangeLabel: 'Levels 50–74',
        identityName: 'Electric Amethyst',
        primaryAccent: '#9C8CFF',
        darkSupportingSurface: '#28243D',
        highlight: '#D9D0FF',
      },
      {
        id: 'legacy',
        tierIndex: 6,
        name: 'Legacy',
        levelRangeLabel: 'Levels 75–100',
        identityName: 'Luminous Platinum',
        primaryAccent: '#FFF2CE',
        darkSupportingSurface: '#353128',
        highlight: '#FFFFFF',
        secondaryCeremonialAccent: '#FFD15C',
        additionalCeremonialAccent: '#40C9FF',
      },
    ] as const;

    assert.equal(RANK_PRESENTATION_ORDER.length, 6);

    for (const spec of expected) {
      const token = RANK_PRESENTATION_TOKENS[spec.id];
      assert.ok(token, `Missing rank token for ${spec.id}`);
      assert.equal(token.tierIndex, spec.tierIndex);
      assert.equal(token.name, spec.name);
      assert.equal(token.levelRangeLabel, spec.levelRangeLabel);
      assert.equal(token.canonical.identityName, spec.identityName);
      assert.equal(token.canonical.primaryAccent, spec.primaryAccent);
      assert.equal(token.canonical.darkSupportingSurface, spec.darkSupportingSurface);
      assert.equal(token.canonical.highlight, spec.highlight);

      if (spec.id === 'legacy') {
        assert.equal(token.canonical.secondaryCeremonialAccent, '#FFD15C');
        assert.equal(token.canonical.additionalCeremonialAccent, '#40C9FF');
      }

      // Carbon theme must ground directly on approved dark supporting surface & exact highlight
      assert.equal(token.carbon.emblemWellBackground, spec.darkSupportingSurface);
      assert.equal(token.carbon.emblemRim, spec.primaryAccent);
      assert.equal(token.carbon.emblemHighlight, spec.highlight);

      // Ivory theme must retain canonical rim & highlight on dark emblem well while providing accessible badges
      assert.equal(token.ivory.emblemWellBackground, spec.darkSupportingSurface);
      assert.equal(token.ivory.emblemRim, spec.primaryAccent);
      assert.equal(token.ivory.emblemHighlight, spec.highlight);

      // Complete particle & ceremonial references
      assert.ok(token.particlePalette.length >= 4);
      assert.ok(token.particlePalette.includes(spec.primaryAccent));
      assert.ok(token.particlePalette.includes(spec.highlight));
      assert.ok(token.ceremonialLighting.auraGradientCarbon.startsWith('radial-gradient'));
      assert.ok(token.ceremonialLighting.auraGradientIvory.startsWith('radial-gradient'));
      assert.equal(token.ceremonialLighting.rimSpecular, spec.highlight);

      assert.equal(getRankPresentationToken(spec.id, 'carbon').appearance, token.carbon);
      assert.equal(getRankPresentationToken(spec.id, 'ivory').appearance, token.ivory);
    }
  });
});
