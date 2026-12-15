import { useEffect, useRef, useState } from 'react';
import { RacingHud } from './components/RacingHud';
import { StartMenu } from './components/StartMenu';
import { GameEngine } from './game/GameEngine';
import { loadRecords } from './game/openWorldEvents';
import { CameraMode, CarId, DistrictId, HudTelemetry, WeatherPreset } from './game/types';

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  rpmNorm: 0.14,
  gear: 1,
  boost: 65,
  isBoosting: false,
  isDrifting: false,
  driftScoreLive: 0,
  driftMultiplier: 1,
  totalDriftScore: 0,
  bestDriftChain: 0,
  district: 'kurogane',
  districtLabel: 'Kurogane Spire Core',
  carId: 'valkyrie',
  carColorId: 'violet',
  cameraMode: 'chase',
  playerX: 0,
  playerZ: -35,
  playerHeading: 0,
  activeRace: null,
  nearbyEvent: null,
  activeDriftZone: null,
  banner: null,
  records: loadRecords(),
  audioMuted: false,
  audioUnlocked: false,
  contextLost: false,
  fps: 60,
  rainIntensity: 0.55,
  weatherPreset: 'auto',
  weatherLabel: 'Steady Rain',
  bigBudgetFx: true,
  inStartMenu: true,
  tourActive: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new GameEngine(el, (snap) => {
      setTelemetry(snap);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectCar = (id: CarId) => engineRef.current?.selectCar(id);
  const handleSelectPaint = (colorId: string) => engineRef.current?.setCarPaint(colorId);
  const handleSelectWeather = (preset: WeatherPreset) => engineRef.current?.setWeatherPreset(preset);
  const handleCycleWeather = () => engineRef.current?.cycleWeatherPreset();
  const handleStartDrive = () => engineRef.current?.startDrive(false);
  const handleStartTour = () => engineRef.current?.startDrive(true);
  const handleToggleTour = () => engineRef.current?.toggleTourMode();
  const handleOpenMenu = () => engineRef.current?.openStartMenu();
  const handleSelectCamera = (mode: CameraMode) => engineRef.current?.setCameraMode(mode);
  const handleInspectAngle = (angle: 'front' | 'back' | 'side' | 'driver') =>
    engineRef.current?.setInspectAngle(angle);
  const handleExportGlb = () => engineRef.current?.exportActiveCarGlb();
  const handleStartRace = (eventId: string) => engineRef.current?.startRace(eventId, true);
  const handleCancelRace = () => engineRef.current?.cancelRace();
  const handleTeleport = (d: DistrictId) => engineRef.current?.teleportToDistrict(d);
  const handleReset = () => engineRef.current?.resetToStreet();
  const handleToggleMute = () => engineRef.current?.toggleMute();
  const handleToggleFx = () => engineRef.current?.toggleBigBudgetFx();
  const handleTouchInput = (partial: Record<string, boolean>) =>
    engineRef.current?.setTouchInput(partial);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#060913]">
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />
      {telemetry.inStartMenu ? (
        <StartMenu
          telemetry={telemetry}
          onSelectCar={handleSelectCar}
          onSelectPaint={handleSelectPaint}
          onSelectWeather={handleSelectWeather}
          onStartDrive={handleStartDrive}
          onStartTour={handleStartTour}
          onToggleMute={handleToggleMute}
        />
      ) : (
        <RacingHud
          telemetry={telemetry}
          onSelectCar={handleSelectCar}
          onSelectCamera={handleSelectCamera}
          onInspectAngle={handleInspectAngle}
          onExportGlb={handleExportGlb}
          onStartRace={handleStartRace}
          onCancelRace={handleCancelRace}
          onTeleportDistrict={handleTeleport}
          onResetCar={handleReset}
          onToggleMute={handleToggleMute}
          onToggleFx={handleToggleFx}
          onCycleWeather={handleCycleWeather}
          onToggleTour={handleToggleTour}
          onOpenMenu={handleOpenMenu}
          onTouchInput={handleTouchInput}
        />
      )}
    </main>
  );
}
