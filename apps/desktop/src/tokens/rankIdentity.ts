import type { RankTierId } from '@me/contracts';

export type AppearanceTheme = 'carbon' | 'ivory';

export interface RankThemeAppearanceTokens {
  surfaceTint: string;
  borderAccent: string;
  badgeBg: string;
  badgeInk: string;
  titleInk: string;
  emblemCore: string;
  emblemRim: string;
  emblemHighlight: string;
  glow: string;
}

export interface RankPresentationToken {
  id: RankTierId;
  tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  name: string;
  archetype: string;
  levelRangeLabel: string;
  materialFinish: string;
  hueFamily: string;
  carbon: RankThemeAppearanceTokens;
  ivory: RankThemeAppearanceTokens;
  particlePalette: readonly [string, string, string, string];
  ceremonialLighting: {
    auraGradientCarbon: string;
    auraGradientIvory: string;
    rimSpecular: string;
  };
}

/**
 * Authoritative Vibrant Rank Identity presentation tokens for Phase 02.1.
 * Strictly separated from `@me/progression` rules/math and strictly isolated from
 * ordinary workspace XP tracks (which intentionally remain Mineral Green).
 * Future Phase 02.2 / 02.3 emblems, celebrations, and Hall of Fame monuments bind here.
 */
export const RANK_PRESENTATION_TOKENS: Record<RankTierId, RankPresentationToken> = {
  origin: {
    id: 'origin',
    tierIndex: 1,
    name: 'Origin',
    archetype: 'First Light Forge',
    levelRangeLabel: 'Levels 01–09',
    materialFinish: 'Matte Obsidian Steel & Burnished Amber Edge',
    hueFamily: 'Graphite Slate / Amber Spark',
    carbon: {
      surfaceTint: 'rgba(245, 158, 11, 0.10)',
      borderAccent: 'rgba(245, 158, 11, 0.36)',
      badgeBg: 'rgba(245, 158, 11, 0.18)',
      badgeInk: '#FCD34D',
      titleInk: '#F3EFE6',
      emblemCore: '#3F424A',
      emblemRim: '#F59E0B',
      emblemHighlight: '#FDE68A',
      glow: 'rgba(245, 158, 11, 0.24)',
    },
    ivory: {
      surfaceTint: 'rgba(180, 83, 9, 0.08)',
      borderAccent: 'rgba(146, 64, 14, 0.34)',
      badgeBg: '#F6E7CC',
      badgeInk: '#78350F',
      titleInk: '#151515',
      emblemCore: '#4B5563',
      emblemRim: '#B45309',
      emblemHighlight: '#F59E0B',
      glow: 'rgba(180, 83, 9, 0.18)',
    },
    particlePalette: ['#F59E0B', '#FDE68A', '#9CA3AF', '#F2EFE6'],
    ceremonialLighting: {
      auraGradientCarbon: 'radial-gradient(circle at 50% 35%, rgba(245, 158, 11, 0.26), rgba(63, 66, 74, 0.10) 65%, transparent 100%)',
      auraGradientIvory: 'radial-gradient(circle at 50% 35%, rgba(180, 83, 9, 0.18), rgba(75, 85, 99, 0.06) 65%, transparent 100%)',
      rimSpecular: '#FCD34D',
    },
  },
  motion: {
    id: 'motion',
    tierIndex: 2,
    name: 'Motion',
    archetype: 'Kinetic Vector',
    levelRangeLabel: 'Levels 10–19',
    materialFinish: 'Anodized Cobalt Alloy & Crisp Ice Bevel',
    hueFamily: 'Electric Cobalt',
    carbon: {
      surfaceTint: 'rgba(66, 99, 235, 0.16)',
      borderAccent: 'rgba(96, 165, 250, 0.44)',
      badgeBg: 'rgba(66, 99, 235, 0.24)',
      badgeInk: '#93C5FD',
      titleInk: '#EBF2FF',
      emblemCore: '#2563EB',
      emblemRim: '#60A5FA',
      emblemHighlight: '#DBEAFE',
      glow: 'rgba(59, 130, 246, 0.30)',
    },
    ivory: {
      surfaceTint: 'rgba(37, 99, 235, 0.08)',
      borderAccent: 'rgba(29, 78, 216, 0.34)',
      badgeBg: '#DCE7FE',
      badgeInk: '#1E3A8A',
      titleInk: '#151515',
      emblemCore: '#1D4ED8',
      emblemRim: '#3B82F6',
      emblemHighlight: '#93C5FD',
      glow: 'rgba(37, 99, 235, 0.20)',
    },
    particlePalette: ['#3B82F6', '#60A5FA', '#93C5FD', '#FFFFFF'],
    ceremonialLighting: {
      auraGradientCarbon: 'radial-gradient(circle at 50% 35%, rgba(59, 130, 246, 0.32), rgba(37, 99, 235, 0.08) 68%, transparent 100%)',
      auraGradientIvory: 'radial-gradient(circle at 50% 35%, rgba(29, 78, 216, 0.18), rgba(59, 130, 246, 0.06) 68%, transparent 100%)',
      rimSpecular: '#93C5FD',
    },
  },
  discipline: {
    id: 'discipline',
    tierIndex: 3,
    name: 'Discipline',
    archetype: 'Tempered Lattice',
    levelRangeLabel: 'Levels 20–34',
    materialFinish: 'Cut Viridian Emerald & Mint Crystalline Facet',
    hueFamily: 'Viridian Emerald',
    carbon: {
      surfaceTint: 'rgba(16, 185, 129, 0.14)',
      borderAccent: 'rgba(52, 211, 153, 0.44)',
      badgeBg: 'rgba(16, 185, 129, 0.22)',
      badgeInk: '#6EE7B7',
      titleInk: '#ECFDF5',
      emblemCore: '#059669',
      emblemRim: '#34D399',
      emblemHighlight: '#A7F3D0',
      glow: 'rgba(16, 185, 129, 0.28)',
    },
    ivory: {
      surfaceTint: 'rgba(4, 120, 87, 0.08)',
      borderAccent: 'rgba(4, 120, 87, 0.34)',
      badgeBg: '#D3F1E5',
      badgeInk: '#064E3B',
      titleInk: '#151515',
      emblemCore: '#047857',
      emblemRim: '#10B981',
      emblemHighlight: '#6EE7B7',
      glow: 'rgba(4, 120, 87, 0.20)',
    },
    particlePalette: ['#10B981', '#34D399', '#6EE7B7', '#D1FAE5'],
    ceremonialLighting: {
      auraGradientCarbon: 'radial-gradient(circle at 50% 35%, rgba(16, 185, 129, 0.30), rgba(5, 150, 105, 0.08) 68%, transparent 100%)',
      auraGradientIvory: 'radial-gradient(circle at 50% 35%, rgba(4, 120, 87, 0.18), rgba(16, 185, 129, 0.06) 68%, transparent 100%)',
      rimSpecular: '#6EE7B7',
    },
  },
  ascent: {
    id: 'ascent',
    tierIndex: 4,
    name: 'Ascent',
    archetype: 'Apex Flame',
    levelRangeLabel: 'Levels 35–49',
    materialFinish: 'Molten Vermilion Ceramic & Ember Edge',
    hueFamily: 'Signal Vermilion',
    carbon: {
      surfaceTint: 'rgba(255, 89, 52, 0.16)',
      borderAccent: 'rgba(255, 122, 89, 0.46)',
      badgeBg: 'rgba(255, 89, 52, 0.24)',
      badgeInk: '#FF9E84',
      titleInk: '#FFF1EC',
      emblemCore: '#EA431F',
      emblemRim: '#FF5934',
      emblemHighlight: '#FFB49E',
      glow: 'rgba(255, 89, 52, 0.32)',
    },
    ivory: {
      surfaceTint: 'rgba(201, 54, 22, 0.08)',
      borderAccent: 'rgba(180, 46, 16, 0.36)',
      badgeBg: '#FADCD4',
      badgeInk: '#7F1D0E',
      titleInk: '#151515',
      emblemCore: '#C93616',
      emblemRim: '#FF5934',
      emblemHighlight: '#FF9E84',
      glow: 'rgba(201, 54, 22, 0.22)',
    },
    particlePalette: ['#FF5934', '#FF8A65', '#FBBF24', '#FFE4DC'],
    ceremonialLighting: {
      auraGradientCarbon: 'radial-gradient(circle at 50% 35%, rgba(255, 89, 52, 0.34), rgba(234, 67, 31, 0.08) 68%, transparent 100%)',
      auraGradientIvory: 'radial-gradient(circle at 50% 35%, rgba(201, 54, 22, 0.19), rgba(255, 89, 52, 0.06) 68%, transparent 100%)',
      rimSpecular: '#FF9E84',
    },
  },
  mastery: {
    id: 'mastery',
    tierIndex: 5,
    name: 'Mastery',
    archetype: 'Sovereign Prism',
    levelRangeLabel: 'Levels 50–74',
    materialFinish: 'Deep Royal Amethyst & Orchid Specular',
    hueFamily: 'Royal Amethyst',
    carbon: {
      surfaceTint: 'rgba(168, 85, 247, 0.16)',
      borderAccent: 'rgba(192, 132, 252, 0.46)',
      badgeBg: 'rgba(168, 85, 247, 0.24)',
      badgeInk: '#D8B4FE',
      titleInk: '#F7EEFF',
      emblemCore: '#7E22CE',
      emblemRim: '#A855F7',
      emblemHighlight: '#E9D5FF',
      glow: 'rgba(168, 85, 247, 0.32)',
    },
    ivory: {
      surfaceTint: 'rgba(109, 40, 217, 0.08)',
      borderAccent: 'rgba(91, 33, 182, 0.36)',
      badgeBg: '#EAE0FD',
      badgeInk: '#4C1D95',
      titleInk: '#151515',
      emblemCore: '#6D28D9',
      emblemRim: '#9333EA',
      emblemHighlight: '#C084FC',
      glow: 'rgba(109, 40, 217, 0.21)',
    },
    particlePalette: ['#A855F7', '#C084FC', '#E879F9', '#F3E8FF'],
    ceremonialLighting: {
      auraGradientCarbon: 'radial-gradient(circle at 50% 35%, rgba(168, 85, 247, 0.34), rgba(126, 34, 206, 0.08) 68%, transparent 100%)',
      auraGradientIvory: 'radial-gradient(circle at 50% 35%, rgba(109, 40, 217, 0.19), rgba(168, 85, 247, 0.06) 68%, transparent 100%)',
      rimSpecular: '#D8B4FE',
    },
  },
  legacy: {
    id: 'legacy',
    tierIndex: 6,
    name: 'Legacy',
    archetype: 'Sovereign Aurelia',
    levelRangeLabel: 'Levels 75–100',
    materialFinish: 'Architectural Sovereign Gold & Warm Ivory Rim',
    hueFamily: 'Sovereign Solar Gold',
    carbon: {
      surfaceTint: 'rgba(234, 179, 8, 0.16)',
      borderAccent: 'rgba(250, 204, 21, 0.50)',
      badgeBg: 'rgba(234, 179, 8, 0.24)',
      badgeInk: '#FDE047',
      titleInk: '#FEFCE8',
      emblemCore: '#CA8A04',
      emblemRim: '#FACC15',
      emblemHighlight: '#FEF08A',
      glow: 'rgba(250, 204, 21, 0.34)',
    },
    ivory: {
      surfaceTint: 'rgba(133, 77, 14, 0.09)',
      borderAccent: 'rgba(133, 77, 14, 0.40)',
      badgeBg: '#F4E5B8',
      badgeInk: '#613906',
      titleInk: '#151515',
      emblemCore: '#854D0E',
      emblemRim: '#CA8A04',
      emblemHighlight: '#FACC15',
      glow: 'rgba(133, 77, 14, 0.22)',
    },
    particlePalette: ['#FACC15', '#FDE047', '#D9BD86', '#FFFFFF'],
    ceremonialLighting: {
      auraGradientCarbon: 'radial-gradient(circle at 50% 35%, rgba(250, 204, 21, 0.36), rgba(202, 138, 4, 0.10) 68%, transparent 100%)',
      auraGradientIvory: 'radial-gradient(circle at 50% 35%, rgba(133, 77, 14, 0.20), rgba(202, 138, 4, 0.07) 68%, transparent 100%)',
      rimSpecular: '#FEF08A',
    },
  },
};

export const RANK_PRESENTATION_ORDER: readonly RankPresentationToken[] = [
  RANK_PRESENTATION_TOKENS.origin,
  RANK_PRESENTATION_TOKENS.motion,
  RANK_PRESENTATION_TOKENS.discipline,
  RANK_PRESENTATION_TOKENS.ascent,
  RANK_PRESENTATION_TOKENS.mastery,
  RANK_PRESENTATION_TOKENS.legacy,
];

export function getRankPresentationToken(
  tierId: RankTierId,
  theme: AppearanceTheme
): { token: RankPresentationToken; appearance: RankThemeAppearanceTokens } {
  const token = RANK_PRESENTATION_TOKENS[tierId];
  return {
    token,
    appearance: theme === 'ivory' ? token.ivory : token.carbon,
  };
}
