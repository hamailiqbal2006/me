import React, { useMemo, useRef, useState } from 'react';
import type { ProgressionDomainEvent, ProgressionStandingSnapshot, RankTierId } from '@me/contracts';
import {
  ASSET_PROVENANCE_REGISTRY,
  CHARACTER_CATALOGUE,
  CHARACTER_THEME_PACK_MANIFEST,
  PROTOTYPE_CHARACTER_IDS,
  getAssetProvenance,
  getCharacterById,
  getProjectedOfflineStorageBudget,
  resolveCharacterProgressionState,
  resolveCharacterTransitionDirective,
} from '@me/characters';
import { getRankPresentationToken } from '../tokens/rankIdentity.ts';
import {
  CharacterStageCanvas,
  type InspectionViewPreset,
  type StagePlaybackMode,
  type StageTelemetrySnapshot,
} from './CharacterStageCanvas.tsx';
import { type RenderingSpikeReport, runWebGl2RenderingSpike } from './renderingSpike.ts';

interface CharacterLabPanelProps {
  readonly theme: 'carbon' | 'ivory';
  readonly reducedMotion: boolean;
  readonly onToggleReducedMotion: (next: boolean) => void;
}

const ALL_TIERS: readonly RankTierId[] = ['origin', 'motion', 'discipline', 'ascent', 'mastery', 'legacy'];

function buildSimulatedStanding(level: number, highestReached: number): ProgressionStandingSnapshot {
  const tierFor = (lvl: number): { id: RankTierId; idx: 1 | 2 | 3 | 4 | 5 | 6 } => {
    if (lvl <= 9) return { id: 'origin', idx: 1 };
    if (lvl <= 19) return { id: 'motion', idx: 2 };
    if (lvl <= 34) return { id: 'discipline', idx: 3 };
    if (lvl <= 49) return { id: 'ascent', idx: 4 };
    if (lvl <= 74) return { id: 'mastery', idx: 5 };
    return { id: 'legacy', idx: 6 };
  };
  const tier = tierFor(level);
  const peak = tierFor(Math.max(level, highestReached));
  return {
    activeXp: (level - 1) * 200,
    level,
    tierId: tier.id,
    tierIndex: tier.idx,
    xpIntoCurrentLevel: 0,
    xpRequiredForNextLevel: level === 100 ? 0 : 120,
    progressPercent: 0,
    isMaxLevel: level === 100,
    highestLevelReached: Math.max(level, highestReached),
    highestTierId: peak.id,
    highestTierIndex: peak.idx,
    highestActiveXpReached: (Math.max(level, highestReached) - 1) * 200,
    totalHistoricalEarnedXp: (Math.max(level, highestReached) - 1) * 200,
    totalHistoricalPenaltyXp: 0,
    promotionCount: level > 1 ? 1 : 0,
    demotionCount: level < highestReached ? 1 : 0,
    recoveryCount: 0,
    maxLevelReachedOnce: highestReached === 100,
    policyVersion: '2026.02.1',
  };
}

export const CharacterLabPanel: React.FC<CharacterLabPanelProps> = ({
  theme,
  reducedMotion,
  onToggleReducedMotion,
}) => {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        const proto = PROTOTYPE_CHARACTER_IDS[idx];
        if (proto) {
          const char = getCharacterById(proto);
          if (char) {
            setSelectedId(char.id);
            setSimCurrentLevel(char.level);
            setSimPeakLevel((prev) => Math.max(prev, char.level));
            setPaused(false);
            setPlaybackMode('entrance');
            setPlaybackNonce((n) => n + 1);
          }
        }
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        setPaused(false);
        setPlaybackMode('entrance');
        setPlaybackNonce((n) => n + 1);
      } else if (e.key.toLowerCase() === 'd' && e.shiftKey && !e.ctrlKey) {
        setDiagnosticsOpen((o) => !o);
      } else if (e.key.toLowerCase() === 'x' && e.shiftKey && !e.ctrlKey) {
        setSpikeReport(runWebGl2RenderingSpike());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const urlParams = new URLSearchParams(window.location.search);
  const reqProto = urlParams.get('proto');
  const reqCam = (urlParams.get('cam') as InspectionViewPreset | null) ?? 'default';
  const reqStaticInspect = urlParams.get('staticInspect') === '1';

  const initialProto =
    (reqProto ? getCharacterById(reqProto) : undefined) ??
    getCharacterById('iron_man') ??
    CHARACTER_CATALOGUE[0];

  const [selectedId, setSelectedId] = useState<string>(initialProto.id);
  const [viewPreset, setViewPreset] = useState<InspectionViewPreset>(reqCam);
  const [playbackMode, setPlaybackMode] = useState<StagePlaybackMode>(
    reqStaticInspect ? 'neutral_inspect' : reqCam === 'hero_pose' || reqCam === 'closeup_hands' ? 'static' : 'entrance'
  );
  const [playbackNonce, setPlaybackNonce] = useState(1);
  const [paused, setPaused] = useState(reqStaticInspect || reqCam === 'hero_pose' || reqCam === 'closeup_hands');
  const [isLockedSim, setIsLockedSim] = useState(false);
  const [forceFallback, setForceFallback] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [catalogueTierFilter, setCatalogueTierFilter] = useState<RankTierId | 'all'>('all');

  const [telemetry, setTelemetry] = useState<StageTelemetrySnapshot | null>(null);
  const [spikeReport, setSpikeReport] = useState<RenderingSpikeReport | null>(null);
  const [simPeakLevel, setSimPeakLevel] = useState<number>(92);
  const [simCurrentLevel, setSimCurrentLevel] = useState<number>(initialProto.level);
  const [simNotice, setSimNotice] = useState<string>('Prototype showcase ready — drag viewport to orbit.');

  const selectedCharacter = useMemo(
    () => getCharacterById(selectedId) ?? CHARACTER_CATALOGUE[0],
    [selectedId]
  );

  const { token: tierToken, appearance: tierAppearance } = useMemo(
    () => getRankPresentationToken(selectedCharacter.tierId, theme),
    [selectedCharacter.tierId, theme]
  );

  const storageBudget = useMemo(() => getProjectedOfflineStorageBudget(), []);
  const selectedProvenance = useMemo(
    () => getAssetProvenance(selectedCharacter.provenanceId),
    [selectedCharacter.provenanceId]
  );

  const prototypeCharacters = useMemo(
    () =>
      PROTOTYPE_CHARACTER_IDS.map((id) => getCharacterById(id)).filter(
        (c): c is NonNullable<typeof c> => Boolean(c)
      ),
    []
  );

  const filteredCatalogue = useMemo(
    () =>
      catalogueTierFilter === 'all'
        ? CHARACTER_CATALOGUE
        : CHARACTER_CATALOGUE.filter((c) => c.tierId === catalogueTierFilter),
    [catalogueTierFilter]
  );

  const projectionSummary = useMemo(() => {
    const standing = buildSimulatedStanding(simCurrentLevel, simPeakLevel);
    return resolveCharacterProgressionState(standing, []);
  }, [simCurrentLevel, simPeakLevel]);

  const selectCharacterAndPlay = (id: string, mode: StagePlaybackMode = 'entrance') => {
    const char = getCharacterById(id);
    if (!char) return;
    setSelectedId(id);
    setSimCurrentLevel(char.level);
    setSimPeakLevel((prev) => Math.max(prev, char.level));
    setPaused(false);
    setPlaybackMode(mode);
    setPlaybackNonce((n) => n + 1);
  };

  const triggerSimulatedLifecycle = (action: 'unlock' | 'demote' | 'reclaim' | 'skip_jump') => {
    if (action === 'unlock') {
      const prev = buildSimulatedStanding(Math.max(1, selectedCharacter.level - 1), Math.max(1, selectedCharacter.level - 1));
      const curr = buildSimulatedStanding(selectedCharacter.level, selectedCharacter.level);
      const evt: ProgressionDomainEvent = {
        eventId: 'lab-unlock',
        type: 'LEVEL_PROMOTED',
        transactionId: 'tx-lab-1',
        idempotencyKey: 'idem-lab-1',
        occurredAtUtc: new Date().toISOString(),
        localDate: '2026-12-07',
        previousLevel: prev.level,
        newLevel: curr.level,
        previousTierId: prev.tierId,
        newTierId: curr.tierId,
        previousTierIndex: prev.tierIndex,
        newTierIndex: curr.tierIndex,
        appliedDeltaXp: 350,
        isFirstTimeStanding: true,
        isReclaimedStanding: false,
        firstTimeLevelsCrossed: [curr.level],
        policyVersion: '2026.02.1',
      };
      const directive = resolveCharacterTransitionDirective(prev, curr, [evt]);
      setIsLockedSim(false);
      setPaused(false);
      setSimCurrentLevel(curr.level);
      setSimPeakLevel((p) => Math.max(p, curr.level));
      setPlaybackMode('entrance');
      setPlaybackNonce((n) => n + 1);
      setSimNotice(`Simulated ${directive.kind} -> ${directive.targetCharacter.displayName} (${directive.ceremonyIntensity})`);
      return;
    }

    if (action === 'skip_jump') {
      const prev = buildSimulatedStanding(1, 1);
      const curr = buildSimulatedStanding(selectedCharacter.level, selectedCharacter.level);
      const directive = resolveCharacterTransitionDirective(prev, curr, []);
      setIsLockedSim(false);
      setPaused(false);
      setSimCurrentLevel(curr.level);
      setSimPeakLevel((p) => Math.max(p, curr.level));
      setPlaybackMode('entrance');
      setPlaybackNonce((n) => n + 1);
      setSimNotice(
        `Multi-level skip (Lvl 1 -> Lvl ${curr.level}) coalesced straight into ${directive.targetCharacter.displayName}`
      );
      return;
    }

    if (action === 'demote') {
      const prev = buildSimulatedStanding(selectedCharacter.level, Math.max(selectedCharacter.level, simPeakLevel));
      const nextLvl = Math.max(1, selectedCharacter.level - 2);
      const curr = buildSimulatedStanding(nextLvl, prev.highestLevelReached);
      const directive = resolveCharacterTransitionDirective(prev, curr, []);
      setPaused(false);
      setSimCurrentLevel(curr.level);
      setSimPeakLevel(curr.highestLevelReached);
      setPlaybackMode('demotion');
      setPlaybackNonce((n) => n + 1);
      setSimNotice(
        `Demotion transition -> active dropped to Lvl ${curr.level}, while Lvl ${prev.highestLevelReached} unlock stays permanently preserved.`
      );
      void directive;
      return;
    }

    // Reclaim
    const peak = Math.max(selectedCharacter.level, simPeakLevel);
    const prev = buildSimulatedStanding(Math.max(1, selectedCharacter.level - 2), peak);
    const curr = buildSimulatedStanding(selectedCharacter.level, peak);
    const directive = resolveCharacterTransitionDirective(prev, curr, []);
    setIsLockedSim(false);
    setPaused(false);
    setSimCurrentLevel(curr.level);
    setSimPeakLevel(peak);
    setPlaybackMode('reclaim');
    setPlaybackNonce((n) => n + 1);
    setSimNotice(
      `Reclaim transition (${directive.kind}) -> ${directive.targetCharacter.displayName} restored without treating as brand-new unlock.`
    );
  };

  const toggleFullscreen = async () => {
    const el = stageWrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    } else if (el.requestFullscreen) {
      await el.requestFullscreen().catch(() => {
        setIsFullscreen((v) => !v);
      });
      setIsFullscreen(true);
    } else {
      setIsFullscreen((v) => !v);
    }
  };

  const surfaceBg =
    theme === 'ivory'
      ? 'radial-gradient(circle at 50% 38%, #FFFFFF 0%, #EDE9DF 65%, #DFDAD0 100%)'
      : 'radial-gradient(circle at 50% 38%, #1C1D24 0%, #111114 68%, #0B0B0D 100%)';

  return (
    <section
      data-testid="character-lab-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        width: '100%',
      }}
    >
      {/* HERO 3D COLLECTIBLE STAGE — VISUAL-FIRST DOMINANCE */}
      <div
        ref={stageWrapperRef}
        style={{
          position: isFullscreen ? 'fixed' : 'relative',
          inset: isFullscreen ? 0 : undefined,
          zIndex: isFullscreen ? 999 : 1,
          height: isFullscreen ? '100vh' : 'clamp(470px, calc(100vh - 205px), 560px)',
          borderRadius: isFullscreen ? 0 : '22px',
          background: surfaceBg,
          border: isFullscreen ? 'none' : '1px solid var(--border-strong)',
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.28)',
        }}
      >
        {/* Subtle Rank Accent Atmospheric Backglow */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: `radial-gradient(circle at 50% 42%, ${selectedCharacter.accentColors.energyHex}18 0%, transparent 58%)`,
          }}
        />

        {/* Real-Time Three.js Stage */}
        <CharacterStageCanvas
          character={selectedCharacter}
          theme={theme}
          playbackMode={playbackMode}
          playbackNonce={playbackNonce}
          reducedMotion={reducedMotion}
          isLocked={isLockedSim}
          forceFallback={forceFallback}
          paused={paused}
          viewPreset={viewPreset}
          onPlaybackComplete={(doneMode) => {
            if (doneMode === 'entrance' || doneMode === 'reclaim') {
              setPlaybackMode('idle');
            }
          }}
          onTelemetryUpdate={setTelemetry}
        />

        {/* Minimal Editorial Top-Left Identity Overlay */}
        <div
          style={{
            position: 'absolute',
            top: 22,
            left: 24,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            maxWidth: '420px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: '9999px',
                background: tierAppearance.badgeBg,
                border: `1px solid ${tierAppearance.borderAccent}`,
                fontFamily: 'var(--font-mono)',
                fontSize: '0.68rem',
                fontWeight: 700,
                letterSpacing: '0.06em',
                color: tierAppearance.badgeInk,
              }}
            >
              LVL {String(selectedCharacter.level).padStart(2, '0')} · {tierToken.name.toUpperCase()}
            </span>
            <span
              style={{
                padding: '3px 9px',
                borderRadius: '9999px',
                background: 'var(--surface-sunken)',
                border: '1px solid var(--border-strong)',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.66rem',
                color: 'var(--ink-secondary)',
              }}
            >
              {isLockedSim ? 'LOCKED SILHOUETTE' : playbackMode.toUpperCase()}
            </span>
          </div>

          <h2
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontWeight: 900,
              fontSize: 'clamp(1.75rem, 3vw, 2.55rem)',
              lineHeight: 0.96,
              letterSpacing: '-0.03em',
              color: theme === 'ivory' ? '#111111' : '#F2EFE6',
              textTransform: 'uppercase',
            }}
          >
            {selectedCharacter.displayName.replace(/\s*\([^)]*\)/, '')}.
          </h2>

          <p
            style={{
              margin: 0,
              fontFamily: 'var(--font-sans)',
              fontSize: '0.78rem',
              fontWeight: 500,
              color: theme === 'ivory' ? 'rgba(17,17,17,0.72)' : 'rgba(242,239,230,0.72)',
            }}
          >
            {selectedCharacter.canonicalIncarnation}
          </p>
        </div>

        {/* Minimal Stage Action Controls — Top Right */}
        <div
          style={{
            position: 'absolute',
            top: 22,
            right: 22,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            data-testid="lab-replay-btn"
            onClick={() => {
              setViewPreset('default');
              setPaused(false);
              setPlaybackMode('entrance');
              setPlaybackNonce((n) => n + 1);
            }}
            style={stageBtnStyle(theme, true, selectedCharacter.accentColors.primaryHex)}
          >
            Replay Entrance
          </button>

          {(playbackMode === 'entrance' || playbackMode === 'reclaim') && (
            <button
              type="button"
              data-testid="lab-skip-btn"
              onClick={() => setPlaybackMode('idle')}
              style={stageBtnStyle(theme, false)}
            >
              Skip
            </button>
          )}

          <button
            type="button"
            data-testid="lab-pause-btn"
            onClick={() => {
              setViewPreset('default');
              setPaused((p) => !p);
              if (playbackMode === 'neutral_inspect') setPlaybackMode('idle');
            }}
            style={stageBtnStyle(theme, false)}
          >
            {paused ? 'Resume Idle' : 'Static Pose'}
          </button>

          <button
            type="button"
            data-testid="lab-reduced-btn"
            onClick={() => onToggleReducedMotion(!reducedMotion)}
            style={stageBtnStyle(theme, reducedMotion, '#6F9D83')}
          >
            {reducedMotion ? 'Reduced: ON' : 'Reduced: OFF'}
          </button>

          <button
            type="button"
            data-testid="lab-fullscreen-btn"
            onClick={toggleFullscreen}
            style={stageBtnStyle(theme, false)}
          >
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
        </div>

        {/* Minimal Live FPS Badge Bottom-Right */}
        {telemetry && (
          <div
            style={{
              position: 'absolute',
              bottom: 86,
              right: 22,
              pointerEvents: 'none',
              padding: '4px 10px',
              borderRadius: '9999px',
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-strong)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.68rem',
              color: 'var(--ink-secondary)',
            }}
          >
            {telemetry.fps} FPS · {telemetry.frameMs} ms · {telemetry.triangles.toLocaleString()} tris
          </div>
        )}

        {/* Six Prototype Switcher Rail Docked Cleanly Along Bottom Edge */}
        <div
          style={{
            position: 'absolute',
            left: 18,
            right: 18,
            bottom: 16,
            display: 'grid',
            gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
            gap: '8px',
          }}
        >
          {prototypeCharacters.map((proto) => {
            const active = proto.id === selectedCharacter.id;
            const shortName =
              proto.id === 'daredevil'
                ? 'Daredevil'
                : proto.id === 'spider_man'
                  ? 'Spider-Man'
                  : proto.id === 'iron_man'
                    ? 'Iron Man'
                    : proto.id === 'thor'
                      ? 'Thor'
                      : proto.id === 'scarlet_witch'
                        ? 'Scarlet Witch'
                        : 'Galactus';
            return (
              <button
                key={proto.id}
                type="button"
                data-testid={`proto-btn-${proto.id}`}
                onClick={() => selectCharacterAndPlay(proto.id, 'entrance')}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '2px',
                  padding: '9px 12px',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  background: active
                    ? theme === 'ivory'
                      ? 'rgba(17, 17, 17, 0.92)'
                      : 'rgba(242, 239, 230, 0.94)'
                    : theme === 'ivory'
                      ? 'rgba(255, 255, 255, 0.72)'
                      : 'rgba(21, 21, 26, 0.74)',
                  border: active
                    ? `1px solid ${proto.accentColors.energyHex}`
                    : '1px solid var(--border-strong)',
                  color: active
                    ? theme === 'ivory'
                      ? '#F2EFE6'
                      : '#111111'
                    : theme === 'ivory'
                      ? '#111111'
                      : '#F2EFE6',
                  backdropFilter: 'blur(12px)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%' }}>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '9999px',
                      background: proto.accentColors.energyHex,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.62rem',
                      opacity: 0.72,
                    }}
                  >
                    LVL {String(proto.level).padStart(2, '0')}
                  </span>
                </div>
                <span
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontWeight: 800,
                    fontSize: '0.78rem',
                    letterSpacing: '-0.01em',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    width: '100%',
                  }}
                >
                  {shortName}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* COMPACT SIMULATION & DIAGNOSTICS DRAWER BELOW STAGE */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          gap: '12px',
          alignItems: 'center',
          padding: '14px 18px',
          borderRadius: '16px',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {(
            [
              ['hero_pose', 'Hero Pose', 'static'],
              ['front', 'Front', 'neutral_inspect'],
              ['three_quarter', '3/4', 'neutral_inspect'],
              ['side', 'Side', 'neutral_inspect'],
              ['rear', 'Rear', 'neutral_inspect'],
              ['closeup_helmet', 'Helmet', 'neutral_inspect'],
              ['closeup_hands', 'Hands & Armor', 'static'],
            ] as const
          ).map(([preset, label, pMode]) => (
            <button
              key={preset}
              type="button"
              data-testid={`inspect-preset-${preset}`}
              onClick={() => {
                setViewPreset(preset);
                setPaused(true);
                setPlaybackMode(pMode);
                setPlaybackNonce((n) => n + 1);
              }}
              style={chipActionStyle(viewPreset === preset)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => triggerSimulatedLifecycle('unlock')}
            style={chipActionStyle()}
          >
            Simulate Unlock
          </button>
          <button
            type="button"
            onClick={() => triggerSimulatedLifecycle('skip_jump')}
            style={chipActionStyle()}
          >
            Multi-Level Skip
          </button>
          <button
            type="button"
            onClick={() => triggerSimulatedLifecycle('demote')}
            style={chipActionStyle()}
          >
            Simulate Demotion
          </button>
          <button
            type="button"
            onClick={() => triggerSimulatedLifecycle('reclaim')}
            style={chipActionStyle()}
          >
            Simulate Reclaim
          </button>
          <button
            type="button"
            onClick={() => setIsLockedSim((v) => !v)}
            style={chipActionStyle(isLockedSim)}
          >
            {isLockedSim ? 'Unlock Preview' : 'Locked Silhouette'}
          </button>
          <button
            type="button"
            onClick={() => setForceFallback((v) => !v)}
            style={chipActionStyle(forceFallback)}
          >
            {forceFallback ? 'Restore 3D Rig' : 'Test Fallback Asset'}
          </button>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.7rem',
              color: 'var(--ink-secondary)',
              marginLeft: '4px',
            }}
          >
            {simNotice}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            data-testid="lab-toggle-catalogue"
            onClick={() => setCatalogueOpen((o) => !o)}
            style={chipActionStyle(catalogueOpen)}
          >
            {catalogueOpen ? 'Hide 100-Roster' : 'Browse 100-Roster'}
          </button>
          <button
            type="button"
            data-testid="lab-toggle-diagnostics"
            onClick={() => setDiagnosticsOpen((o) => !o)}
            style={chipActionStyle(diagnosticsOpen)}
          >
            {diagnosticsOpen ? 'Hide Diagnostics & Spike' : 'Diagnostics & Spike'}
          </button>
        </div>
      </div>

      {/* COLLAPSIBLE TECHNICAL DIAGNOSTICS, RENDERING SPIKE & PROVENANCE PANEL */}
      {diagnosticsOpen && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '14px',
            padding: '18px',
            borderRadius: '18px',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-strong)',
          }}
        >
          {/* WebGL2 Rendering Architecture Spike */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.95rem' }}>
                WebGL2 Architecture Spike
              </span>
              <button
                type="button"
                data-testid="lab-run-spike-btn"
                onClick={() => setSpikeReport(runWebGl2RenderingSpike())}
                style={chipActionStyle(true)}
              >
                Run Spike Benchmark
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              Selected: <strong>Approach C (Hybrid Real-Time Three.js PBR + Lazy Chunk + Sculpt Fallback)</strong> —{' '}
              replaces non-interactive 2.5D sprites while guaranteeing 0 KB overhead on initial Today launch.
            </p>
            {spikeReport ? (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: 'var(--surface-sunken)',
                  border: '1px solid var(--border-hairline)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.7rem',
                  color: 'var(--ink-secondary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div>GPU: {spikeReport.gpuRenderer}</div>
                <div>
                  P50 / P95 Frame: {spikeReport.measuredP50FrameMs}ms / {spikeReport.measuredP95FrameMs}ms (~
                  {spikeReport.estimatedSpikeFps} FPS)
                </div>
                <div>
                  Heap Before/Peak/Post-Dispose:{' '}
                  {spikeReport.jsHeapBeforeMb !== null
                    ? `${spikeReport.jsHeapBeforeMb} / ${spikeReport.jsHeapPeakMb} / ${spikeReport.jsHeapAfterDisposeMb} MB`
                    : 'performance.memory not exposed in context'}
                </div>
                <div>Max Texture: {spikeReport.maxTextureSize}px</div>
              </div>
            ) : (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                Click "Run Spike Benchmark" to execute live WebGL2 adapter + disposal measurement.
              </span>
            )}
          </div>

          {/* Provenance & Licensing Transparency */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.95rem' }}>
              Provenance & Legal Status ({ASSET_PROVENANCE_REGISTRY.size} entries)
            </span>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              <strong>Commercial Distribution Authorized:</strong>{' '}
              {CHARACTER_THEME_PACK_MANIFEST.isCommercialDistributionAuthorized ? 'Yes' : 'No (Prototype Only)'}.
              <br />
              {selectedProvenance?.creatorOrSource} · Status:{' '}
              <code>{selectedProvenance?.licenseOrPermissionStatus}</code>
            </p>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--ink-secondary)' }}>
              Projected Phase 02.2B 100-Pack Target: {storageBudget.projectedFull100PackRangeMb.minMb}–
              {storageBudget.projectedFull100PackRangeMb.maxMb} MB (Cap: {storageBudget.activeCacheBudgetCapMb} MB)
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--ink-secondary)' }}>
              Sim Standing: Level {projectionSummary.activeLevel} · Historical Peak Level{' '}
              {projectionSummary.highestHistoricalLevel} · Permanently Unlocked: {projectionSummary.unlockedCount}/100
            </div>
          </div>

          {/* Character Rationale & Limitations */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.95rem' }}>
              Canonical Power Rationale — {selectedCharacter.displayName}
            </span>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              <strong>Placement:</strong> {selectedCharacter.hierarchyRationale}
              <br />
              <strong>Limitation:</strong> {selectedCharacter.canonicalLimitations}
              <br />
              <strong>Animation Family:</strong> <code>{selectedCharacter.animationProfile.family}</code> (
              {selectedCharacter.animationProfile.defaultCeremonyIntensity})
            </p>
          </div>
        </div>
      )}

      {/* COLLAPSIBLE 100-CHARACTER CATALOGUE BROWSER */}
      {catalogueOpen && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            padding: '18px',
            borderRadius: '18px',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-strong)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.98rem' }}>
              100-Level Character Progression Roster ({filteredCatalogue.length} shown)
            </span>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setCatalogueTierFilter('all')}
                style={chipActionStyle(catalogueTierFilter === 'all')}
              >
                All (100)
              </button>
              {ALL_TIERS.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setCatalogueTierFilter(tier)}
                  style={chipActionStyle(catalogueTierFilter === tier)}
                >
                  {tier.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
              gap: '8px',
              maxHeight: '340px',
              overflowY: 'auto',
              paddingRight: '4px',
            }}
          >
            {filteredCatalogue.map((char) => {
              const isSelected = char.id === selectedCharacter.id;
              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => selectCharacterAndPlay(char.id, 'entrance')}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    background: isSelected ? 'var(--surface-interactive)' : 'transparent',
                    border: isSelected
                      ? `1px solid ${char.accentColors.energyHex}`
                      : '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--ink-secondary)' }}>
                    <span>LVL {String(char.level).padStart(2, '0')} · {char.tierId.toUpperCase()}</span>
                    <span>{char.assetRef.hasInteractive3dPrototype ? '3D RIG' : 'FALLBACK'}</span>
                  </div>
                  <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.84rem' }}>
                    {char.displayName}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--ink-secondary)', lineHeight: 1.3 }}>
                    {char.canonicalIncarnation}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

function stageBtnStyle(
  theme: 'carbon' | 'ivory',
  highlighted: boolean,
  accentHex = '#FF5934'
): React.CSSProperties {
  return {
    padding: '7px 12px',
    borderRadius: '9999px',
    cursor: 'pointer',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.68rem',
    fontWeight: 700,
    letterSpacing: '0.03em',
    backdropFilter: 'blur(10px)',
    background: highlighted
      ? accentHex
      : theme === 'ivory'
        ? 'rgba(255, 255, 255, 0.78)'
        : 'rgba(21, 21, 26, 0.78)',
    border: highlighted ? `1px solid ${accentHex}` : '1px solid var(--border-strong)',
    color: highlighted ? '#FFFFFF' : theme === 'ivory' ? '#111111' : '#F2EFE6',
  };
}

function chipActionStyle(active = false): React.CSSProperties {
  return {
    padding: '6px 11px',
    borderRadius: '9999px',
    cursor: 'pointer',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.68rem',
    fontWeight: 600,
    background: active ? 'var(--accent-action)' : 'var(--surface-interactive)',
    border: active ? '1px solid var(--accent-action)' : '1px solid var(--border-strong)',
    color: active ? 'var(--me-on-vermilion)' : 'var(--ink-primary)',
  };
}
