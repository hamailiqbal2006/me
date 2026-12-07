import type { RankTierId } from '@me/contracts';

export type AppearanceTheme = 'carbon' | 'ivory';

export interface CanonicalRankColours {
  readonly identityName: string;
  readonly primaryAccent: string;
  readonly darkSupportingSurface: string;
  readonly highlight: string;
  readonly secondaryCeremonialAccent?: string;
  readonly additionalCeremonialAccent?: string;
}

export interface RankThemeAppearanceTokens {
  readonly cardBackground: string;
  readonly borderAccent: string;
  readonly emblemWellBackground: string;
  readonly emblemRim: string;
  readonly emblemHighlight: string;
  readonly badgeBg: string;
  readonly badgeInk: string;
  readonly titleInk: string;
  readonly mutedInk: string;
  readonly glow: string;
}

export interface RankPresentationToken {
  readonly id: RankTierId;
  readonly tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  readonly name: string;
  readonly levelRangeLabel: string;
  readonly materialFinish: string;
  readonly canonical: CanonicalRankColours;
  readonly carbon: RankThemeAppearanceTokens;
  readonly ivory: RankThemeAppearanceTokens;
  readonly particlePalette: readonly string[];
  readonly ceremonialLighting: {
    readonly auraGradientCarbon: string;
    readonly auraGradientIvory: string;
    readonly rimSpecular: string;
  };
}

/**
 * Authoritative Vibrant Rank Identity presentation tokens for Phase 02.1.1.
 * Strictly separated from `@me/progression` rules/math and strictly isolated from
 * ordinary workspace UI and Mineral Green XP progress tracks.
 */
export const RANK_PRESENTATION_TOKENS: Record<RankTierId, RankPresentationToken> = {
  origin: {
    id: 'origin',
    tierIndex: 1,
    name: 'Origin',
    levelRangeLabel: 'Levels 01–09',
    materialFinish: 'Cryo-Cut Ion Steel',
    canonical: {
      identityName: 'Ion Cyan',
      primaryAccent: '#40C9FF',
      darkSupportingSurface: '#142D38',
      highlight: '#B5EEFF',
    },
    carbon: {
      cardBackground: 'linear-gradient(155deg, #142D38 0%, #161C20 100%)',
      borderAccent: 'rgba(64, 201, 255, 0.42)',
      emblemWellBackground: '#142D38',
      emblemRim: '#40C9FF',
      emblemHighlight: '#B5EEFF',
      badgeBg: 'rgba(64, 201, 255, 0.18)',
      badgeInk: '#B5EEFF',
      titleInk: '#F2EFE6',
      mutedInk: '#A3CBD9',
      glow: 'rgba(64, 201, 255, 0.28)',
    },
    ivory: {
      cardBackground: 'linear-gradient(155deg, #E8F6FC 0%, #FAF7F0 100%)',
      borderAccent: 'rgba(13, 110, 148, 0.34)',
      emblemWellBackground: '#142D38',
      emblemRim: '#40C9FF',
      emblemHighlight: '#B5EEFF',
      badgeBg: '#D4EFFA',
      badgeInk: '#0A4B66',
      titleInk: '#151515',
      mutedInk: '#2F5666',
      glow: 'rgba(64, 201, 255, 0.22)',
    },
    particlePalette: ['#40C9FF', '#B5EEFF', '#142D38', '#FFFFFF'],
    ceremonialLighting: {
      auraGradientCarbon:
        'radial-gradient(circle at 50% 35%, rgba(64, 201, 255, 0.32), rgba(20, 45, 56, 0.20) 65%, transparent 100%)',
      auraGradientIvory:
        'radial-gradient(circle at 50% 35%, rgba(64, 201, 255, 0.22), rgba(20, 45, 56, 0.08) 65%, transparent 100%)',
      rimSpecular: '#B5EEFF',
    },
  },
  motion: {
    id: 'motion',
    tierIndex: 2,
    name: 'Motion',
    levelRangeLabel: 'Levels 10–19',
    materialFinish: 'Forged Solar Alloy',
    canonical: {
      identityName: 'Solar Orange',
      primaryAccent: '#FF783E',
      darkSupportingSurface: '#37251C',
      highlight: '#FFBA91',
    },
    carbon: {
      cardBackground: 'linear-gradient(155deg, #37251C 0%, #1C1917 100%)',
      borderAccent: 'rgba(255, 120, 62, 0.45)',
      emblemWellBackground: '#37251C',
      emblemRim: '#FF783E',
      emblemHighlight: '#FFBA91',
      badgeBg: 'rgba(255, 120, 62, 0.20)',
      badgeInk: '#FFBA91',
      titleInk: '#F2EFE6',
      mutedInk: '#DDB6A0',
      glow: 'rgba(255, 120, 62, 0.30)',
    },
    ivory: {
      cardBackground: 'linear-gradient(155deg, #FCECE3 0%, #FAF7F0 100%)',
      borderAccent: 'rgba(181, 67, 20, 0.34)',
      emblemWellBackground: '#37251C',
      emblemRim: '#FF783E',
      emblemHighlight: '#FFBA91',
      badgeBg: '#FAD9C9',
      badgeInk: '#7A2A0A',
      titleInk: '#151515',
      mutedInk: '#693B28',
      glow: 'rgba(255, 120, 62, 0.22)',
    },
    particlePalette: ['#FF783E', '#FFBA91', '#37251C', '#FFFFFF'],
    ceremonialLighting: {
      auraGradientCarbon:
        'radial-gradient(circle at 50% 35%, rgba(255, 120, 62, 0.34), rgba(55, 37, 28, 0.22) 65%, transparent 100%)',
      auraGradientIvory:
        'radial-gradient(circle at 50% 35%, rgba(255, 120, 62, 0.22), rgba(55, 37, 28, 0.08) 65%, transparent 100%)',
      rimSpecular: '#FFBA91',
    },
  },
  discipline: {
    id: 'discipline',
    tierIndex: 3,
    name: 'Discipline',
    levelRangeLabel: 'Levels 20–34',
    materialFinish: 'Tempered Emerald Glass',
    canonical: {
      identityName: 'Emerald',
      primaryAccent: '#46E89A',
      darkSupportingSurface: '#173429',
      highlight: '#B2FFD5',
    },
    carbon: {
      cardBackground: 'linear-gradient(155deg, #173429 0%, #151D19 100%)',
      borderAccent: 'rgba(70, 232, 154, 0.44)',
      emblemWellBackground: '#173429',
      emblemRim: '#46E89A',
      emblemHighlight: '#B2FFD5',
      badgeBg: 'rgba(70, 232, 154, 0.18)',
      badgeInk: '#B2FFD5',
      titleInk: '#F2EFE6',
      mutedInk: '#A3D6BE',
      glow: 'rgba(70, 232, 154, 0.28)',
    },
    ivory: {
      cardBackground: 'linear-gradient(155deg, #E5F8EE 0%, #FAF7F0 100%)',
      borderAccent: 'rgba(13, 122, 74, 0.34)',
      emblemWellBackground: '#173429',
      emblemRim: '#46E89A',
      emblemHighlight: '#B2FFD5',
      badgeBg: '#CEF2DF',
      badgeInk: '#064E30',
      titleInk: '#151515',
      mutedInk: '#255B43',
      glow: 'rgba(70, 232, 154, 0.22)',
    },
    particlePalette: ['#46E89A', '#B2FFD5', '#173429', '#FFFFFF'],
    ceremonialLighting: {
      auraGradientCarbon:
        'radial-gradient(circle at 50% 35%, rgba(70, 232, 154, 0.32), rgba(23, 52, 41, 0.22) 65%, transparent 100%)',
      auraGradientIvory:
        'radial-gradient(circle at 50% 35%, rgba(70, 232, 154, 0.22), rgba(23, 52, 41, 0.08) 65%, transparent 100%)',
      rimSpecular: '#B2FFD5',
    },
  },
  ascent: {
    id: 'ascent',
    tierIndex: 4,
    name: 'Ascent',
    levelRangeLabel: 'Levels 35–49',
    materialFinish: 'Sovereign Cast Gold',
    canonical: {
      identityName: 'Radiant Gold',
      primaryAccent: '#FFD15C',
      darkSupportingSurface: '#382F19',
      highlight: '#FFF0B0',
    },
    carbon: {
      cardBackground: 'linear-gradient(155deg, #382F19 0%, #1D1A15 100%)',
      borderAccent: 'rgba(255, 209, 92, 0.48)',
      emblemWellBackground: '#382F19',
      emblemRim: '#FFD15C',
      emblemHighlight: '#FFF0B0',
      badgeBg: 'rgba(255, 209, 92, 0.20)',
      badgeInk: '#FFF0B0',
      titleInk: '#F2EFE6',
      mutedInk: '#DED0A4',
      glow: 'rgba(255, 209, 92, 0.30)',
    },
    ivory: {
      cardBackground: 'linear-gradient(155deg, #FAF1D8 0%, #FAF7F0 100%)',
      borderAccent: 'rgba(138, 96, 12, 0.36)',
      emblemWellBackground: '#382F19',
      emblemRim: '#FFD15C',
      emblemHighlight: '#FFF0B0',
      badgeBg: '#F4E3B2',
      badgeInk: '#5E4104',
      titleInk: '#151515',
      mutedInk: '#614F26',
      glow: 'rgba(255, 209, 92, 0.24)',
    },
    particlePalette: ['#FFD15C', '#FFF0B0', '#382F19', '#FFFFFF'],
    ceremonialLighting: {
      auraGradientCarbon:
        'radial-gradient(circle at 50% 35%, rgba(255, 209, 92, 0.34), rgba(56, 47, 25, 0.22) 65%, transparent 100%)',
      auraGradientIvory:
        'radial-gradient(circle at 50% 35%, rgba(255, 209, 92, 0.24), rgba(56, 47, 25, 0.08) 65%, transparent 100%)',
      rimSpecular: '#FFF0B0',
    },
  },
  mastery: {
    id: 'mastery',
    tierIndex: 5,
    name: 'Mastery',
    levelRangeLabel: 'Levels 50–74',
    materialFinish: 'Amethyst Prism Core',
    canonical: {
      identityName: 'Electric Amethyst',
      primaryAccent: '#9C8CFF',
      darkSupportingSurface: '#28243D',
      highlight: '#D9D0FF',
    },
    carbon: {
      cardBackground: 'linear-gradient(155deg, #28243D 0%, #191821 100%)',
      borderAccent: 'rgba(156, 140, 255, 0.46)',
      emblemWellBackground: '#28243D',
      emblemRim: '#9C8CFF',
      emblemHighlight: '#D9D0FF',
      badgeBg: 'rgba(156, 140, 255, 0.22)',
      badgeInk: '#D9D0FF',
      titleInk: '#F2EFE6',
      mutedInk: '#C2BBE8',
      glow: 'rgba(156, 140, 255, 0.32)',
    },
    ivory: {
      cardBackground: 'linear-gradient(155deg, #EFEBFD 0%, #FAF7F0 100%)',
      borderAccent: 'rgba(78, 57, 178, 0.34)',
      emblemWellBackground: '#28243D',
      emblemRim: '#9C8CFF',
      emblemHighlight: '#D9D0FF',
      badgeBg: '#E1DAFC',
      badgeInk: '#36238A',
      titleInk: '#151515',
      mutedInk: '#4A4175',
      glow: 'rgba(156, 140, 255, 0.22)',
    },
    particlePalette: ['#9C8CFF', '#D9D0FF', '#28243D', '#FFFFFF'],
    ceremonialLighting: {
      auraGradientCarbon:
        'radial-gradient(circle at 50% 35%, rgba(156, 140, 255, 0.34), rgba(40, 36, 61, 0.24) 65%, transparent 100%)',
      auraGradientIvory:
        'radial-gradient(circle at 50% 35%, rgba(156, 140, 255, 0.22), rgba(40, 36, 61, 0.08) 65%, transparent 100%)',
      rimSpecular: '#D9D0FF',
    },
  },
  legacy: {
    id: 'legacy',
    tierIndex: 6,
    name: 'Legacy',
    levelRangeLabel: 'Levels 75–100',
    materialFinish: 'Luminous Platinum Crown',
    canonical: {
      identityName: 'Luminous Platinum',
      primaryAccent: '#FFF2CE',
      darkSupportingSurface: '#353128',
      highlight: '#FFFFFF',
      secondaryCeremonialAccent: '#FFD15C',
      additionalCeremonialAccent: '#40C9FF',
    },
    carbon: {
      cardBackground: 'linear-gradient(155deg, #353128 0%, #1C1B18 100%)',
      borderAccent: 'rgba(255, 242, 206, 0.52)',
      emblemWellBackground: '#353128',
      emblemRim: '#FFF2CE',
      emblemHighlight: '#FFFFFF',
      badgeBg: 'rgba(255, 242, 206, 0.20)',
      badgeInk: '#FFF2CE',
      titleInk: '#FFFFFF',
      mutedInk: '#D9D2C0',
      glow: 'rgba(255, 242, 206, 0.34)',
    },
    ivory: {
      cardBackground: 'linear-gradient(155deg, #F3EEE1 0%, #FAF7F0 100%)',
      borderAccent: 'rgba(53, 49, 40, 0.42)',
      emblemWellBackground: '#353128',
      emblemRim: '#FFF2CE',
      emblemHighlight: '#FFFFFF',
      badgeBg: '#353128',
      badgeInk: '#FFF2CE',
      titleInk: '#151515',
      mutedInk: '#4A453B',
      glow: 'rgba(255, 209, 92, 0.26)',
    },
    particlePalette: ['#FFF2CE', '#FFFFFF', '#FFD15C', '#40C9FF'],
    ceremonialLighting: {
      auraGradientCarbon:
        'radial-gradient(circle at 50% 35%, rgba(255, 242, 206, 0.36), rgba(255, 209, 92, 0.16) 45%, rgba(64, 201, 255, 0.10) 72%, transparent 100%)',
      auraGradientIvory:
        'radial-gradient(circle at 50% 35%, rgba(255, 209, 92, 0.24), rgba(64, 201, 255, 0.10) 65%, transparent 100%)',
      rimSpecular: '#FFFFFF',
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
