import React, { useEffect, useRef } from 'react';
import { ROAD_LINES, WORLD_HALF } from '../game/cityWorld';
import { CIRCUIT_EVENTS, DRIFT_ZONES, SPEED_TRAPS } from '../game/openWorldEvents';
import { ActiveRaceState } from '../game/types';

interface MiniMapProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  activeRace: ActiveRaceState | null;
}

export const MiniMap: React.FC<MiniMapProps> = ({
  playerX,
  playerZ,
  playerHeading,
  activeRace,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 148;
    const half = size * 0.5;
    const scale = size / (WORLD_HALF * 1.9);

    ctx.clearRect(0, 0, size, size);

    // Background circle clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#070a12';
    ctx.fillRect(0, 0, size, size);

    // District tint zones
    const toMapX = (wx: number) => half + (wx - playerX) * scale;
    const toMapY = (wz: number) => half + (wz - playerZ) * scale;

    // Road grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 2;
    for (const line of ROAD_LINES) {
      const mx = toMapX(line);
      ctx.beginPath();
      ctx.moveTo(mx, 0);
      ctx.lineTo(mx, size);
      ctx.stroke();

      const my = toMapY(line);
      ctx.beginPath();
      ctx.moveTo(0, my);
      ctx.lineTo(size, my);
      ctx.stroke();
    }

    // Harbor edge line
    const harborX = toMapX(768);
    ctx.fillStyle = 'rgba(14, 116, 144, 0.28)';
    ctx.fillRect(harborX, 0, size - harborX, size);

    // Drift Zones (Magenta rings)
    ctx.strokeStyle = '#ec4899';
    ctx.lineWidth = 1.5;
    for (const dz of DRIFT_ZONES) {
      ctx.beginPath();
      ctx.arc(toMapX(dz.x), toMapY(dz.z), dz.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Speed Traps (Cyan squares)
    ctx.fillStyle = '#22d3ee';
    for (const st of SPEED_TRAPS) {
      ctx.fillRect(toMapX(st.x) - 2.5, toMapY(st.z) - 2.5, 5, 5);
    }

    // Circuit Start Gates (Amber diamonds)
    ctx.fillStyle = '#f59e0b';
    for (const ev of CIRCUIT_EVENTS) {
      const x = toMapX(ev.startX);
      const y = toMapY(ev.startZ);
      ctx.beginPath();
      ctx.moveTo(x, y - 4);
      ctx.lineTo(x + 4, y);
      ctx.lineTo(x, y + 4);
      ctx.lineTo(x - 4, y);
      ctx.closePath();
      ctx.fill();
    }

    // Active Race Next Checkpoint
    if (activeRace) {
      const cx = toMapX(activeRace.nextCheckpoint.x);
      const cy = toMapY(activeRace.nextCheckpoint.z);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Player Heading Arrow at center
    ctx.save();
    ctx.translate(half, half);
    // In world XZ: yaw=0 -> +Z (down on map if +Z is down), yaw increases toward +X (right)
    ctx.rotate(-playerHeading);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(0, 6.5);
    ctx.lineTo(-4.5, -5);
    ctx.lineTo(0, -2.5);
    ctx.lineTo(4.5, -5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();

    // Outer crisp rim
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(half, half, half - 1.5, 0, Math.PI * 2);
    ctx.stroke();
  }, [playerX, playerZ, playerHeading, activeRace]);

  return (
    <canvas
      ref={canvasRef}
      width={148}
      height={148}
      aria-label="City radar map"
      className="w-[132px] h-[132px] sm:w-[148px] sm:h-[148px] rounded-full shrink-0"
    />
  );
};
