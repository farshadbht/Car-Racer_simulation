import React from 'react';
import { CloudRain, Film, Play, Volume2, VolumeX } from 'lucide-react';
import { CAR_ORDER, CAR_SPECS, PAINT_OPTIONS } from '../game/carSpecs';
import { CarId, HudTelemetry, WeatherPreset } from '../game/types';

interface StartMenuProps {
  telemetry: HudTelemetry;
  onSelectCar: (id: CarId) => void;
  onSelectPaint: (colorId: string) => void;
  onSelectWeather: (preset: WeatherPreset) => void;
  onStartDrive: () => void;
  onStartTour: () => void;
  onToggleMute: () => void;
}

const WEATHER_MODES: Array<{ id: WeatherPreset; label: string; detail: string }> = [
  { id: 'auto', label: 'Dynamic Storm', detail: 'Cycles light to heavy rain' },
  { id: 'light', label: 'Light Rain', detail: 'Fine drizzle & wet sheen' },
  { id: 'heavy', label: 'Heavy Storm', detail: 'Downpour, mist & reflections' },
  { id: 'clear', label: 'Clear Night', detail: 'Dry air & glowing skyline' },
];

export const StartMenu: React.FC<StartMenuProps> = ({
  telemetry,
  onSelectCar,
  onSelectPaint,
  onSelectWeather,
  onStartDrive,
  onStartTour,
  onToggleMute,
}) => {
  const activeSpec = CAR_SPECS[telemetry.carId];

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-5 sm:p-8 bg-gradient-to-r from-[#060913]/92 via-[#060913]/45 to-transparent">
      {/* Top Bar */}
      <div className="pointer-events-auto flex items-center justify-between gap-6">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
            Neon Downpour
          </h1>
          <span className="hidden sm:inline text-xs text-slate-400">
            Open-World Night Street Racing
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          className="flex items-center gap-2 rounded-lg border border-white/12 bg-[#080b12]/90 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
        >
          {telemetry.audioMuted ? (
            <>
              <VolumeX className="h-3.5 w-3.5 text-rose-400" /> Sound Muted
            </>
          ) : (
            <>
              <Volume2 className="h-3.5 w-3.5 text-cyan-400" /> Procedural Audio
            </>
          )}
        </button>
      </div>

      {/* Left Garage & Weather Panel (keeps live 3D car showcase clearly visible on right) */}
      <div className="pointer-events-auto my-auto w-full max-w-[490px] rounded-xl border border-white/12 bg-[#080b12]/90 p-5 shadow-2xl">
        {/* 4 Cars Selection */}
        <div>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-slate-200">Select Vehicle</span>
            <span className="font-mono-num">
              {activeSpec.topSpeedKmh} km/h max · Keys 1–5
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {CAR_ORDER.map((id, idx) => {
              const car = CAR_SPECS[id];
              const selected = telemetry.carId === id;
              const defaultPaint =
                PAINT_OPTIONS.find((p) => p.id === car.defaultColorId) ?? PAINT_OPTIONS[0];
              const shownPaint = selected
                ? PAINT_OPTIONS.find((p) => p.id === telemetry.carColorId) ?? defaultPaint
                : defaultPaint;
              const isLastOdd = CAR_ORDER.length % 2 === 1 && idx === CAR_ORDER.length - 1;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectCar(id)}
                  className={`rounded-lg border p-2.5 text-left transition-colors ${
                    isLastOdd ? 'col-span-2' : ''
                  } ${
                    selected
                      ? 'border-cyan-400/75 bg-cyan-500/12'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-white truncate">
                      {car.name}
                    </span>
                    <span
                      className="h-3.5 w-3.5 rounded-sm border border-white/25 shrink-0"
                      style={{ backgroundColor: shownPaint.css }}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 truncate">{car.subtitle}</div>
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] font-mono-num text-slate-300">
                    <span>SPD {car.statSpeed}</span>
                    <span aria-hidden="true">·</span>
                    <span>DRF {car.statDrift}</span>
                    <span aria-hidden="true">·</span>
                    <span>ACC {car.statAccel}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Paint Color Picker */}
        <div className="mt-4 border-t border-white/10 pt-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-200">Paint Finish</span>
            <span className="text-slate-400">
              {PAINT_OPTIONS.find((p) => p.id === telemetry.carColorId)?.label ?? 'Custom'}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {PAINT_OPTIONS.map((p) => {
              const active = telemetry.carColorId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPaint(p.id)}
                  title={p.label}
                  aria-label={`Paint ${p.label}`}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-white bg-white/14 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-sm border border-white/20 shrink-0"
                    style={{ backgroundColor: p.css }}
                  />
                  {p.label.split(' ')[0]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Weather Switcher */}
        <div className="mt-4 border-t border-white/10 pt-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <CloudRain className="h-3.5 w-3.5 text-sky-400" />
              Night Weather
            </span>
            <span className="text-slate-400">
              {WEATHER_MODES.find((w) => w.id === telemetry.weatherPreset)?.detail}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {WEATHER_MODES.map((w) => {
              const active = telemetry.weatherPreset === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onSelectWeather(w.id)}
                  className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-sky-400/75 bg-sky-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {w.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Primary & Secondary Actions */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onStartDrive}
            className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-cyan-400 px-4 py-2.5 font-display text-sm font-bold text-slate-950 hover:bg-cyan-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="h-4 w-4 fill-current" />
            Start Drive
          </button>
          <button
            type="button"
            onClick={onStartTour}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-4 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/12 transition-colors whitespace-nowrap shrink-0"
          >
            <Film className="h-3.5 w-3.5 text-amber-300" />
            City Movie Tour (T)
          </button>
        </div>
      </div>

      {/* Subtle Footer Hint */}
      <div className="pointer-events-none flex flex-wrap items-center gap-3 text-xs text-slate-400">
        <span>Drive: WASD / Arrows</span>
        <span aria-hidden="true">·</span>
        <span>Drift: Space</span>
        <span aria-hidden="true">·</span>
        <span>Nitro: Shift</span>
        <span aria-hidden="true">·</span>
        <span>Camera: C</span>
        <span aria-hidden="true">·</span>
        <span>Movie Tour: T</span>
        <span aria-hidden="true">·</span>
        <span>Weather: V</span>
      </div>
    </div>
  );
};
