import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Columns2,
  Download,
  Film,
  Flag,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CAR_ORDER, CAR_SPECS } from '../game/carSpecs';
import { CIRCUIT_EVENTS } from '../game/GameEngine';
import { CameraMode, CarId, DistrictId, HudTelemetry } from '../game/types';
import { MiniMap } from './MiniMap';

interface RacingHudProps {
  telemetry: HudTelemetry;
  onSelectCar: (id: CarId) => void;
  onSelectCamera: (mode: CameraMode) => void;
  onInspectAngle: (angle: 'front' | 'back' | 'side' | 'driver') => void;
  onExportGlb: () => void;
  onStartRace: (eventId: string) => void;
  onCancelRace: () => void;
  onTeleportDistrict: (d: DistrictId) => void;
  onResetCar: () => void;
  onToggleMute: () => void;
  onToggleFx: () => void;
  onCycleWeather: () => void;
  onToggleTour: () => void;
  onOpenMenu: () => void;
  onTouchInput: (partial: Record<string, boolean>) => void;
}

const CAMERA_LABELS: Array<{ mode: CameraMode; label: string }> = [
  { mode: 'chase', label: 'Behind' },
  { mode: 'hood', label: 'Hood' },
  { mode: 'driver', label: 'Driver' },
  { mode: 'movie', label: 'Movie' },
];

const SpeedDial: React.FC<{
  speedKmh: number;
  rpmNorm: number;
  gear: number;
  boost: number;
  isBoosting: boolean;
}> = ({ speedKmh, rpmNorm, gear, boost, isBoosting }) => {
  const maxSpeed = 320;
  const clamped = Math.min(maxSpeed, Math.max(0, speedKmh));
  const startDeg = 140;
  const sweepDeg = 260;
  const pct = clamped / maxSpeed;
  const needleDeg = startDeg + pct * sweepDeg;

  const cx = 68;
  const cy = 66;
  const rOuter = 54;
  const rInner = 42;

  const polar = (deg: number, r: number) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
  };

  const arcPath = (r: number, frac: number) => {
    const endDeg = startDeg + Math.max(0.005, frac) * sweepDeg;
    const [x0, y0] = polar(startDeg, r);
    const [x1, y1] = polar(endDeg, r);
    const largeArc = frac * sweepDeg > 180 ? 1 : 0;
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };

  const [nx, ny] = polar(needleDeg, rOuter - 4);

  return (
    <div className="flex flex-col items-center">
      <svg width="136" height="118" viewBox="0 0 136 118" aria-label="Speed dial">
        {/* Background track */}
        <path
          d={arcPath(rOuter, 1)}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        {/* Active speed arc */}
        <path
          d={arcPath(rOuter, pct)}
          fill="none"
          stroke={isBoosting ? '#f43f5e' : '#22d3ee'}
          strokeWidth="6"
          strokeLinecap="round"
        />
        {/* Inner RPM track & arc */}
        <path
          d={arcPath(rInner, 1)}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d={arcPath(rInner, rpmNorm)}
          fill="none"
          stroke={rpmNorm > 0.85 ? '#ef4444' : '#f59e0b'}
          strokeWidth="3.5"
          strokeLinecap="round"
        />

        {/* Tick marks every 40 km/h */}
        {[0, 40, 80, 120, 160, 200, 240, 280, 320].map((v) => {
          const deg = startDeg + (v / maxSpeed) * sweepDeg;
          const [tx0, ty0] = polar(deg, rOuter - 6);
          const [tx1, ty1] = polar(deg, rOuter + 2);
          return (
            <line
              key={v}
              x1={tx0}
              y1={ty0}
              x2={tx1}
              y2={ty1}
              stroke="rgba(226,232,240,0.45)"
              strokeWidth="1.4"
            />
          );
        })}

        {/* Dial Needle */}
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="#f43f5e"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="4.5" fill="#f8fafc" />

        {/* Center Readout */}
        <text
          x={cx}
          y={cy + 22}
          textAnchor="middle"
          className="font-mono-num fill-white text-[22px] font-bold"
        >
          {speedKmh}
        </text>
        <text x={cx} y={cy + 34} textAnchor="middle" className="fill-slate-400 text-[9px] font-semibold">
          KM/H · G{gear}
        </text>
      </svg>

      {/* Nitro Bar */}
      <div className="w-[118px] -mt-1">
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span>NITRO</span>
          <span className="font-mono-num text-cyan-300">{boost}%</span>
        </div>
        <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full transition-[width] duration-75"
            style={{
              width: `${boost}%`,
              backgroundColor: isBoosting ? '#f43f5e' : '#06b6d4',
            }}
          />
        </div>
      </div>
    </div>
  );
};

export const RacingHud: React.FC<RacingHudProps> = ({
  telemetry,
  onSelectCar,
  onSelectCamera,
  onInspectAngle,
  onExportGlb,
  onStartRace,
  onCancelRace,
  onTeleportDistrict,
  onResetCar,
  onToggleMute,
  onToggleFx,
  onCycleWeather,
  onToggleTour,
  onOpenMenu,
  onTouchInput,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<'drive' | 'events'>('drive');
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [cityShowcaseOpen, setCityShowcaseOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  const activeSpec = CAR_SPECS[telemetry.carId];

  // Keyboard shortcut H to toggle HUD cinema mode
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!telemetry.inStartMenu && e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [telemetry.inStartMenu]);

  if (telemetry.contextLost) {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#06080d] p-6 text-center">
        <div className="max-w-md rounded-xl border border-white/10 bg-[#0d111a] p-6">
          <h1 className="font-display text-xl font-bold text-white">Graphics Context Interrupted</h1>
          <p className="mt-2 text-sm text-slate-400">
            The browser suspended the 3D WebGL viewport. Reload or restore the tab to resume racing.
          </p>
        </div>
      </div>
    );
  }

  // Clean unobstructed City Movie Tour mode for recording clips (press H to hide even the bar)
  if (telemetry.tourActive) {
    if (dockCollapsed) return null;
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center px-4">
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-white/12 bg-[#080b12]/82 px-3.5 py-2 text-xs text-slate-200">
          <span className="font-display font-semibold text-amber-300 whitespace-nowrap shrink-0">
            City Movie Tour
          </span>
          <span className="text-slate-400 whitespace-nowrap shrink-0">{telemetry.weatherLabel}</span>
          <button
            type="button"
            onClick={onCycleWeather}
            className="rounded border border-white/12 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/15 whitespace-nowrap shrink-0"
          >
            Weather (V)
          </button>
          <button
            type="button"
            onClick={onToggleTour}
            className="rounded bg-cyan-400 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap shrink-0"
          >
            Return to Drive (T)
          </button>
          <span className="hidden sm:inline text-[11px] text-slate-400 whitespace-nowrap shrink-0">
            Hide bar: H
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Clean Top-Left District & Active Event Readout */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left District & Active Event Readout */}
        <div className="pointer-events-auto rounded-xl border border-white/10 bg-[#080b12]/88 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-display font-semibold tracking-wide text-cyan-400">
              NEON DOWNPOUR
            </span>
            <span aria-hidden="true">·</span>
            <span>{telemetry.districtLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-sky-300">
              <CloudRain className="h-3 w-3" />
              {telemetry.weatherLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num text-emerald-400">{telemetry.fps} FPS</span>
          </div>

          {telemetry.activeRace ? (
            <div className="mt-1 flex items-center gap-4">
              <div className="font-display text-base font-bold text-white">
                {telemetry.activeRace.name}
              </div>
              <div className="font-mono-num text-sm font-bold text-amber-400">
                {telemetry.activeRace.elapsedSec.toFixed(2)}s
              </div>
              <div className="font-mono-num text-xs text-slate-300">
                CP {telemetry.activeRace.checkpointIndex + 1}/{telemetry.activeRace.totalCheckpoints}
                {telemetry.activeRace.totalLaps > 1
                  ? ` · Lap ${telemetry.activeRace.lap}/${telemetry.activeRace.totalLaps}`
                  : ''}
              </div>
              <button
                type="button"
                onClick={onCancelRace}
                className="ml-1 rounded border border-white/15 px-2 py-0.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0"
              >
                Exit Race
              </button>
            </div>
          ) : telemetry.activeDriftZone ? (
            <div className="mt-1 flex items-center gap-3">
              <span className="font-display text-sm font-bold text-pink-400">
                {telemetry.activeDriftZone.name}
              </span>
              <span className="font-mono-num text-sm font-bold text-white">
                {telemetry.driftScoreLive.toLocaleString()} pts
              </span>
              {telemetry.isDrifting && (
                <span className="font-mono-num text-xs font-bold text-amber-400">
                  {telemetry.driftMultiplier}x Slide
                </span>
              )}
            </div>
          ) : telemetry.nearbyEvent ? (
            <div className="mt-1 flex items-center gap-3">
              <span className="text-sm font-medium text-amber-300">
                {telemetry.nearbyEvent.name}
              </span>
              <button
                type="button"
                onClick={() => onStartRace(telemetry.nearbyEvent!.id)}
                className="rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
              >
                Start Event (E)
              </button>
            </div>
          ) : (
            <div className="mt-0.5 text-xs text-slate-400">
              {activeSpec.name} · {activeSpec.subtitle}
            </div>
          )}
        </div>

        {/* Top-Right Drift Score Counter */}
        <div className="pointer-events-auto rounded-xl border border-white/10 bg-[#080b12]/88 px-4 py-2 text-right">
          <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Drift Score
          </div>
          <div className="font-mono-num text-xl font-bold text-white leading-tight">
            {telemetry.totalDriftScore.toLocaleString()}
          </div>
          {telemetry.driftScoreLive > 0 ? (
            <div className="mt-0.5 flex items-center justify-end gap-1.5 text-xs font-bold">
              <span className="font-mono-num text-pink-400">
                +{telemetry.driftScoreLive.toLocaleString()}
              </span>
              <span className="font-mono-num rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                {telemetry.driftMultiplier}x
              </span>
            </div>
          ) : (
            <div className="mt-0.5 text-[11px] text-slate-400">
              Best Chain: <span className="font-mono-num text-slate-200">{telemetry.bestDriftChain.toLocaleString()}</span>
            </div>
          )}
        </div>
      </div>

      {/* Ephemeral Top-Center Event / Speed Trap Banner */}
      {telemetry.banner && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-20">
          <div className="rounded-xl border border-white/15 bg-[#080b12]/92 px-6 py-3 text-center shadow-2xl">
            <div
              className={`font-display text-lg font-bold tracking-wide ${
                telemetry.banner.accent === 'cyan'
                  ? 'text-cyan-400'
                  : telemetry.banner.accent === 'magenta'
                    ? 'text-pink-400'
                    : telemetry.banner.accent === 'emerald'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
              }`}
            >
              {telemetry.banner.title}
            </div>
            <div className="mt-0.5 text-xs text-slate-300">{telemetry.banner.detail}</div>
          </div>
        </div>
      )}

      {/* Bottom Row: Collapsible Bottom-Center Control Dock + Bottom-Right Telemetry & MiniMap */}
      <div className="flex items-end justify-between gap-4">
        {/* Touch Controls (visible on mobile/touch viewports) */}
        <div className="pointer-events-auto flex md:hidden items-end gap-2">
          <button
            type="button"
            onPointerDown={() => onTouchInput({ left: true })}
            onPointerUp={() => onTouchInput({ left: false })}
            onPointerLeave={() => onTouchInput({ left: false })}
            className="h-12 w-12 rounded-lg border border-white/15 bg-[#080b12]/88 font-display text-sm font-bold text-white active:bg-cyan-500/30"
          >
            L
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput({ right: true })}
            onPointerUp={() => onTouchInput({ right: false })}
            onPointerLeave={() => onTouchInput({ right: false })}
            className="h-12 w-12 rounded-lg border border-white/15 bg-[#080b12]/88 font-display text-sm font-bold text-white active:bg-cyan-500/30"
          >
            R
          </button>
        </div>

        {/* Collapsible Bottom-Center Dock */}
        <div
          className={`pointer-events-auto fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center transition-transform duration-200 ${
            dockCollapsed ? 'translate-y-[calc(100%-24px)]' : 'translate-y-0'
          }`}
          style={{ maxWidth: 'min(980px, 95vw)' }}
        >
          <button
            type="button"
            onClick={() => setDockCollapsed((c) => !c)}
            className="flex items-center gap-1.5 rounded-t-lg border border-b-0 border-white/12 bg-[#080b12]/90 px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" /> Show Controls (H)
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> Hide Controls (H)
              </>
            )}
          </button>

          <div className="w-full rounded-xl border border-white/12 bg-[#080b12]/90 px-3.5 py-2.5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Mode Tabs: Cars/Cam vs Events/Districts */}
              <div className="flex items-center gap-1 rounded-lg bg-white/5 p-0.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('drive')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'drive'
                      ? 'bg-cyan-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Garage & Cam
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('events')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'events'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Races & Districts
                </button>
              </div>

              {activeTab === 'drive' ? (
                <>
                  {/* 5 Cars Switcher */}
                  <div className="flex items-center gap-1">
                    {CAR_ORDER.map((id) => {
                      const c = CAR_SPECS[id];
                      const active = telemetry.carId === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onSelectCar(id)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'border-cyan-400/70 bg-cyan-500/20 text-white'
                              : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <span className="font-mono-num mr-1 text-[11px] text-slate-400">
                            {c.hotkey}
                          </span>
                          {c.name.split(' ')[0]}
                        </button>
                      );
                    })}
                  </div>

                  {/* Camera Selector & Quick View Presets */}
                  <div className="flex items-center gap-1 border-l border-white/10 pl-2.5">
                    <Camera className="h-3.5 w-3.5 text-slate-400 shrink-0 mr-0.5" />
                    {CAMERA_LABELS.map((cam) => (
                      <button
                        key={cam.mode}
                        type="button"
                        onClick={() => onSelectCamera(cam.mode)}
                        className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          telemetry.cameraMode === cam.mode
                            ? 'bg-white/15 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => onInspectAngle('front')}
                      className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/15 hover:text-white whitespace-nowrap shrink-0"
                    >
                      Front
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectAngle('back')}
                      className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/15 hover:text-white whitespace-nowrap shrink-0"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectAngle('side')}
                      className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/15 hover:text-white whitespace-nowrap shrink-0"
                    >
                      Side
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowcaseOpen(true)}
                      className="flex items-center gap-1 rounded-md border border-cyan-400/35 bg-cyan-500/15 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/30 whitespace-nowrap shrink-0"
                    >
                      <LayoutGrid className="h-3 w-3" />
                      Car Views
                    </button>
                    <button
                      type="button"
                      onClick={() => setCityShowcaseOpen(true)}
                      className="flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/30 whitespace-nowrap shrink-0"
                    >
                      <MapIcon className="h-3 w-3" />
                      City Views
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareOpen(true)}
                      className="flex items-center gap-1 rounded-md border border-pink-400/35 bg-pink-500/15 px-2 py-1 text-[11px] font-medium text-pink-200 hover:bg-pink-500/30 whitespace-nowrap shrink-0"
                    >
                      <Columns2 className="h-3 w-3" />
                      Before / After
                    </button>
                    <button
                      type="button"
                      onClick={onExportGlb}
                      className="rounded-md bg-white/8 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/15 whitespace-nowrap shrink-0"
                    >
                      Export GLB
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {CIRCUIT_EVENTS.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => onStartRace(ev.id)}
                      className="flex items-center gap-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 whitespace-nowrap shrink-0"
                    >
                      <Flag className="h-3 w-3" />
                      {ev.name}
                    </button>
                  ))}
                  <div className="flex items-center gap-1 border-l border-white/10 pl-2">
                    <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    {(
                      [
                        ['kurogane', 'Kurogane'],
                        ['akatsuki', 'Akatsuki'],
                        ['minato', 'Minato'],
                      ] as Array<[DistrictId, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onTeleportDistrict(id)}
                        className="rounded-md bg-white/5 px-2 py-1 text-xs text-slate-300 hover:bg-white/15 hover:text-white whitespace-nowrap shrink-0"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Utility Buttons: Weather, Tour, FX Toggle, Menu, Reset & Audio */}
              <div className="flex items-center gap-1 border-l border-white/10 pl-2">
                <button
                  type="button"
                  onClick={onCycleWeather}
                  title="Switch night weather preset (V)"
                  className="flex items-center gap-1 rounded-md border border-white/12 bg-white/5 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-white/12 whitespace-nowrap shrink-0"
                >
                  <CloudRain className="h-3 w-3" />
                  Weather (V)
                </button>
                <button
                  type="button"
                  onClick={onToggleTour}
                  title="Start slow cinematic city tour for recording clips (T)"
                  className="flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 whitespace-nowrap shrink-0"
                >
                  <Film className="h-3 w-3" />
                  Tour (T)
                </button>
                <button
                  type="button"
                  onClick={onToggleFx}
                  title="Toggle Big-Budget Atmosphere & Reflections vs Classic Before Mode (G)"
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    telemetry.bigBudgetFx
                      ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/15 bg-white/5 text-slate-300'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  {telemetry.bigBudgetFx ? 'FX On (G)' : 'Classic (G)'}
                </button>
                <button
                  type="button"
                  onClick={onOpenMenu}
                  title="Return to Start Menu to switch car color & weather (Esc)"
                  className="flex items-center gap-1 rounded-md border border-white/12 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/12 whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Menu
                </button>
                <button
                  type="button"
                  onClick={onResetCar}
                  title="Reset car to nearest street (R)"
                  className="rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  title="Toggle procedural audio (M)"
                  className="rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  {telemetry.audioMuted ? (
                    <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
                  )}
                </button>
              </div>
            </div>

            <div className="mt-1.5 hidden sm:flex items-center justify-center gap-3 border-t border-white/8 pt-1.5 text-[11px] text-slate-400">
              <span>W/↑ Gas</span>
              <span aria-hidden="true">·</span>
              <span>S/↓ Brake</span>
              <span aria-hidden="true">·</span>
              <span>A/D Steer</span>
              <span aria-hidden="true">·</span>
              <span>Space Drift</span>
              <span aria-hidden="true">·</span>
              <span>Shift Nitro</span>
              <span aria-hidden="true">·</span>
              <span>C Cam</span>
              <span aria-hidden="true">·</span>
              <span>T Tour</span>
              <span aria-hidden="true">·</span>
              <span>V Weather</span>
              <span aria-hidden="true">·</span>
              <span>G FX</span>
              <span aria-hidden="true">·</span>
              <span>Esc Menu</span>
            </div>
          </div>
        </div>

        {/* Bottom-Right Speedometer, Boost Bar & Mini-Radar */}
        <div className="pointer-events-auto ml-auto flex items-end gap-3">
          {/* Touch pedals on mobile */}
          <div className="flex md:hidden flex-col gap-1.5">
            <button
              type="button"
              onPointerDown={() => onTouchInput({ boost: true, throttle: true })}
              onPointerUp={() => onTouchInput({ boost: false, throttle: false })}
              onPointerLeave={() => onTouchInput({ boost: false, throttle: false })}
              className="h-10 px-3 rounded-lg border border-cyan-400/40 bg-cyan-500/20 font-display text-xs font-bold text-cyan-200"
            >
              NITRO
            </button>
            <div className="flex gap-1.5">
              <button
                type="button"
                onPointerDown={() => onTouchInput({ handbrake: true })}
                onPointerUp={() => onTouchInput({ handbrake: false })}
                onPointerLeave={() => onTouchInput({ handbrake: false })}
                className="h-11 px-3 rounded-lg border border-pink-400/40 bg-pink-500/20 font-display text-xs font-bold text-pink-200"
              >
                DRIFT
              </button>
              <button
                type="button"
                onPointerDown={() => onTouchInput({ throttle: true })}
                onPointerUp={() => onTouchInput({ throttle: false })}
                onPointerLeave={() => onTouchInput({ throttle: false })}
                className="h-11 px-4 rounded-lg border border-white/20 bg-white/15 font-display text-xs font-bold text-white"
              >
                GAS
              </button>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-3.5 rounded-xl border border-white/10 bg-[#080b12]/88 p-3">
            <SpeedDial
              speedKmh={telemetry.speedKmh}
              rpmNorm={telemetry.rpmNorm}
              gear={telemetry.gear}
              boost={telemetry.boost}
              isBoosting={telemetry.isBoosting}
            />

            <MiniMap
              playerX={telemetry.playerX}
              playerZ={telemetry.playerZ}
              playerHeading={telemetry.playerHeading}
              activeRace={telemetry.activeRace}
            />
          </div>
        </div>
      </div>

      {/* 4-View Car Studio Showcase Modal */}
      {showcaseOpen && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 sm:p-6">
          <div className="w-full max-w-4xl rounded-xl border border-white/15 bg-[#090d16] p-5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Valkyrie RS — 4-View Studio & Web Export
                </h2>
                <p className="text-xs text-slate-400">
                  Procedural geometry · 5,796 mesh triangles (5,840 total rig) · Zero external assets or logos
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href="/models/valkyrie_rs.glb"
                  download="valkyrie_rs.glb"
                  className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .GLB (264 KB)
                </a>
                <button
                  type="button"
                  onClick={() => setShowcaseOpen(false)}
                  aria-label="Close studio showcase"
                  className="rounded-lg border border-white/10 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {(
                [
                  ['Front View', '/renders/front.png'],
                  ['Back View', '/renders/back.png'],
                  ['Side Profile', '/renders/side.png'],
                  ["Driver's Seat Interior", '/renders/driver_seat.png'],
                ] as Array<[string, string]>
              ).map(([label, src]) => (
                <div
                  key={src}
                  className="overflow-hidden rounded-lg border border-white/10 bg-[#060912]"
                >
                  <img
                    src={src}
                    alt={label}
                    className="aspect-video w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                  <div className="flex items-center justify-between px-3 py-1.5 text-xs text-slate-300">
                    <span className="font-medium text-white">{label}</span>
                    <span className="font-mono-num text-[11px] text-slate-400">800×450</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* City Top-Down Map & 3 Street-Level Views Modal */}
      {cityShowcaseOpen && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 sm:p-6">
          <div className="w-full max-w-4xl rounded-xl border border-white/15 bg-[#090d16] p-5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Neon City — Top-Down Map & 3 Street-Level Views
                </h2>
                <p className="text-xs text-slate-400">
                  12 instanced building pieces · 3 districts · canal, arch bridge, waterfall, trees, lane traffic & sidewalk pedestrians
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCityShowcaseOpen(false)}
                aria-label="Close city views showcase"
                className="rounded-lg border border-white/10 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {(
                [
                  ['Top-Down City Map (3 Districts, Canal & Grid)', '/renders/city_topdown_map.png'],
                  ['Street View 1: Kurogane Spire Core & Waterfall', '/renders/street_kurogane.png'],
                  ['Street View 2: Akatsuki Market & Shop Signs', '/renders/street_akatsuki.png'],
                  ['Street View 3: Minato Cable-Stayed Arch Bridge', '/renders/street_minato_bridge.png'],
                ] as Array<[string, string]>
              ).map(([label, src]) => (
                <div
                  key={src}
                  className="overflow-hidden rounded-lg border border-white/10 bg-[#060912]"
                >
                  <img
                    src={src}
                    alt={label}
                    className="aspect-video w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                  <div className="flex items-center justify-between px-3 py-1.5 text-xs text-slate-300">
                    <span className="font-medium text-white">{label}</span>
                    <span className="font-mono-num text-[11px] text-slate-400">960×540</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Side-by-Side Same-Street Before & After Graphics Comparison Modal */}
      {compareOpen && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-4 sm:p-6">
          <div className="w-full max-w-5xl rounded-xl border border-white/15 bg-[#090d16] p-5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Same-Street Graphics Comparison — Before vs. After
                </h2>
                <p className="text-xs text-slate-400">
                  Akatsuki Neon Boulevard · Press <span className="text-cyan-300 font-semibold">G</span> anytime while driving to toggle live · Live FPS:{' '}
                  <span className="font-mono-num text-emerald-400">{telemetry.fps} FPS</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                aria-label="Close comparison modal"
                className="rounded-lg border border-white/10 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 overflow-hidden rounded-lg border border-white/12 bg-[#060912]">
              <img
                src="/renders/before_after_comparison.png"
                alt="Same street before and after big-budget lighting, rain, wet reflections, fog, clouds, bloom, and speed blur"
                className="w-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>

            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <div className="font-display font-semibold text-slate-200">
                  Before — Baseline Scene
                </div>
                <p className="mt-1 text-slate-400">
                  Flat dark sky backdrop, dry asphalt without sign or taillight reflections, minimal distance haze, no shadows, no glow halos, and no motion blur.
                </p>
              </div>
              <div className="rounded-lg border border-cyan-400/25 bg-cyan-500/5 p-3">
                <div className="font-display font-semibold text-cyan-300">
                  After — Atmospheric Weather & Post-FX
                </div>
                <p className="mt-1 text-slate-300">
                  Time-evolving dusk/storm sky with drifting clouds, variable light-to-heavy rain, wet puddle reflections of shop signs &amp; tail lights, drifting canyon mist, soft shadows, light bloom, and radial high-speed blur.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
