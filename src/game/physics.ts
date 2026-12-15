import {
  getGroundHeightAt,
  SpatialHashGrid,
  VIADUCT_HALF_W,
  VIADUCT_X,
} from './cityWorld';
import { AABBCollider, CarSpec } from './types';

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  boost: boolean;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  angularVel: number;
  steerAngle: number;
  wheelSpin: number;
  pitch: number;
  roll: number;
  slopePitch: number;
  boost: number;
  isBoosting: boolean;
  isDrifting: boolean;
  slipRatio: number;
  driftAngleRad: number;
  speedKmh: number;
  rpmNorm: number;
  gear: number;
  onViaduct: boolean;
  impactStrength: number;
  impactX: number;
  impactZ: number;
}

const nearbyScratch: AABBCollider[] = [];

export function createInitialVehicleState(): VehicleState {
  return {
    x: 0,
    y: 0,
    z: -35,
    vx: 0,
    vz: 0,
    yaw: 0, // Facing +Z toward Akatsuki Neon Market
    angularVel: 0,
    steerAngle: 0,
    wheelSpin: 0,
    pitch: 0,
    roll: 0,
    slopePitch: 0,
    boost: 65,
    isBoosting: false,
    isDrifting: false,
    slipRatio: 0,
    driftAngleRad: 0,
    speedKmh: 0,
    rpmNorm: 0.14,
    gear: 1,
    onViaduct: false,
    impactStrength: 0,
    impactX: 0,
    impactZ: 0,
  };
}

export function stepVehiclePhysics(
  state: VehicleState,
  spec: CarSpec,
  input: InputState,
  grid: SpatialHashGrid,
  dt: number,
): void {
  state.impactStrength = 0;

  const fwdX = Math.sin(state.yaw);
  const fwdZ = Math.cos(state.yaw);
  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);

  // Decompose world velocity onto car axes
  let fwdVel = state.vx * fwdX + state.vz * fwdZ;
  let latVel = state.vx * rightX + state.vz * rightZ;
  const speedMs = Math.hypot(fwdVel, latVel);

  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const targetSteer = steerInput * 0.58;
  state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, dt * (11.5 / Math.sqrt(spec.mass)));

  // Boost activation
  const canBoost = input.boost && state.boost > 1.5 && (input.throttle || speedMs > 8);
  state.isBoosting = canBoost;
  if (canBoost) {
    state.boost = Math.max(0, state.boost - dt * 22);
  } else {
    state.boost = Math.min(100, state.boost + dt * 2.2);
  }

  // Max speed in m/s (boost adds +22%)
  const topMs = (spec.topSpeedKmh / 3.6) * (canBoost ? 1.22 : 1.0);

  // Longitudinal throttle / heavy hydraulic brake / reverse
  let accel = 0;
  if (input.throttle || canBoost) {
    const speedFactor = 1 - Math.min(0.88, Math.max(0, fwdVel / topMs) * 0.78);
    accel += (spec.accelPower / Math.pow(spec.mass, 0.25)) * speedFactor;
    if (canBoost) accel += spec.boostPower;
  }
  if (input.brake) {
    if (fwdVel > 1.5) {
      accel -= spec.brakePower;
    } else {
      accel -= spec.accelPower * 0.48; // reverse gear
    }
  }

  // Natural engine braking & aerodynamic drag proportional to speed
  if (!input.throttle && !input.brake && !canBoost) {
    accel -= fwdVel * 0.72 + Math.sign(fwdVel) * 0.85;
  }

  // Handbrake locks rear tires & scrubs speed while rotating tail
  if (input.handbrake && fwdVel > 4) {
    accel -= 10.5;
  }

  fwdVel += accel * dt;
  if (fwdVel < -22) fwdVel = -22;
  if (fwdVel > topMs) fwdVel += (topMs - fwdVel) * Math.min(1, dt * 4);

  // Heavy chassis weight-transfer & rear-axle breakaway on hard turns at speed
  const absLat = Math.abs(latVel);
  const lateralG = Math.abs(steerInput) * speedMs * 0.135;
  const speedBreakaway = lateralG > 2.75 && speedMs > 18;
  const driftTrigger =
    (input.handbrake && speedMs > 10) ||
    speedBreakaway ||
    (absLat > 3.6 && speedMs > 14) ||
    (Math.abs(steerInput) > 0 && speedMs > 22 && input.brake);

  state.isDrifting = driftTrigger && speedMs > 9.5;

  // Steering & rotational yaw inertia (heavier cars carry momentum longer)
  const speedSteerScale = Math.min(1, speedMs / 7.5) * (fwdVel >= -0.5 ? 1 : -1);
  const driftTurnBoost = state.isDrifting ? 1.44 : 1.0;
  const highSpeedSteerDamp = 1 - Math.min(0.38, (speedMs / 92) * 0.38);
  const targetYawRate = steerInput * spec.turnRate * driftTurnBoost * speedSteerScale * highSpeedSteerDamp;
  const yawResponse = (state.isDrifting ? 6.2 : 9.6) / spec.mass;
  state.angularVel += (targetYawRate - state.angularVel) * Math.min(1, dt * yawResponse);
  state.yaw += state.angularVel * dt;

  const newFwdX = Math.sin(state.yaw);
  const newFwdZ = Math.cos(state.yaw);
  const newRightX = Math.cos(state.yaw);
  const newRightZ = -Math.sin(state.yaw);

  // World momentum carries across heading rotation -> genuine rear-end slip!
  const worldVx = fwdVel * fwdX + latVel * rightX;
  const worldVz = fwdVel * fwdZ + latVel * rightZ;

  let nextFwdVel = worldVx * newFwdX + worldVz * newFwdZ;
  let nextLatVel = worldVx * newRightX + worldVz * newRightZ;

  // Tail-kick torque when initiating a hard high-speed turn or tapping handbrake
  if (state.isDrifting && Math.abs(steerInput) > 0 && absLat < 14) {
    nextLatVel -= steerInput * Math.min(9.5, speedMs * 0.28) * dt * 2.2;
  }

  // Forward drive sustain during throttle slides + gentle countersteer catch
  if (state.isDrifting && input.throttle) {
    nextFwdVel += Math.abs(nextLatVel) * 0.26 * dt;
  }
  const isCounterSteering = steerInput !== 0 && Math.sign(steerInput) === Math.sign(nextLatVel);
  const slipSoftness = Math.min(1, absLat / 16);
  const baseGrip = state.isDrifting
    ? spec.driftGrip * (isCounterSteering ? 1.32 : 0.88)
    : spec.normalGrip * (1 - slipSoftness * 0.32);

  nextLatVel *= Math.exp(-baseGrip * dt);

  state.vx = newFwdX * nextFwdVel + newRightX * nextLatVel;
  state.vz = newFwdZ * nextFwdVel + newRightZ * nextLatVel;

  // Integrate position
  state.x += state.vx * dt;
  state.z += state.vz * dt;

  // Ground & Viaduct Height + Guardrails
  const ground = getGroundHeightAt(state.x, state.z, state.y);
  state.onViaduct = ground.onViaduct;
  state.y += (ground.y - state.y) * Math.min(1, dt * 18);

  if (state.onViaduct) {
    const minVx = VIADUCT_X - VIADUCT_HALF_W + 1.35;
    const maxVx = VIADUCT_X + VIADUCT_HALF_W - 1.35;
    if (state.x < minVx) {
      state.x = minVx;
      if (state.vx < 0) state.vx = -state.vx * 0.35;
    } else if (state.x > maxVx) {
      state.x = maxVx;
      if (state.vx > 0) state.vx = -state.vx * 0.35;
    }
  } else {
    // 2-circle capsule vs AABB wall-sliding collision
    const circleOffset = spec.length * 0.28;
    const radius = spec.width * 0.5;
    grid.query(state.x, state.z, 18, nearbyScratch);

    for (let c = 0; c < 2; c++) {
      const sign = c === 0 ? 1 : -1;
      const cx = state.x + newFwdX * circleOffset * sign;
      const cz = state.z + newFwdZ * circleOffset * sign;

      for (let i = 0; i < nearbyScratch.length; i++) {
        const box = nearbyScratch[i];
        const closestX = Math.max(box.minX, Math.min(cx, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(cz, box.maxZ));
        const dx = cx - closestX;
        const dz = cz - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          const dist = Math.sqrt(distSq);
          let nx = 0;
          let nz = 0;
          let pen = 0;
          if (dist > 0.0001) {
            nx = dx / dist;
            nz = dz / dist;
            pen = radius - dist;
          } else {
            nx = -newFwdX;
            nz = -newFwdZ;
            pen = radius * 0.5;
          }

          state.x += nx * pen;
          state.z += nz * pen;

          const vn = state.vx * nx + state.vz * nz;
          if (vn < 0) {
            const impact = -vn;
            if (impact > state.impactStrength && impact > 5) {
              state.impactStrength = impact;
              state.impactX = closestX;
              state.impactZ = closestZ;
            }
            // Project out inward normal velocity + tiny bounce, preserve tangential slide!
            state.vx -= nx * vn * 1.18;
            state.vz -= nz * vn * 1.18;
            state.vx *= 0.94;
            state.vz *= 0.94;
          }
        }
      }
    }
  }

  // Telemetry & suspension polish
  const finalSpeed = Math.hypot(state.vx, state.vz);
  state.speedKmh = finalSpeed * 3.6;
  state.wheelSpin += (nextFwdVel / 0.34) * dt;

  state.driftAngleRad = finalSpeed > 2 ? Math.atan2(nextLatVel, Math.abs(nextFwdVel) + 0.5) : 0;
  state.slipRatio = finalSpeed > 4 ? Math.min(1, Math.abs(nextLatVel) / (finalSpeed * 0.72)) : 0;

  if (state.isDrifting && state.speedKmh > 38) {
    state.boost = Math.min(
      100,
      state.boost + Math.min(1.2, Math.abs(state.driftAngleRad)) * spec.boostChargeMult * dt * 15,
    );
  }

  // 6-speed simulated gearbox RPM
  const speedNorm = Math.min(1, state.speedKmh / spec.topSpeedKmh);
  const gearFloat = speedNorm * 5.6 + 1;
  state.gear = Math.min(6, Math.max(1, Math.floor(gearFloat)));
  const gearFrac = gearFloat - Math.floor(gearFloat);
  state.rpmNorm = Math.min(1, Math.max(0.14, 0.25 + gearFrac * 0.65 + (canBoost ? 0.12 : 0)));

  // Suspension pitch (squat/dive) & body roll
  const targetPitch = Math.max(-0.045, Math.min(0.045, -accel * 0.0009));
  const targetRoll = Math.max(-0.085, Math.min(0.085, nextLatVel * 0.006));
  state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 10);
  state.roll += (targetRoll - state.roll) * Math.min(1, dt * 10);

  // Road slope pitch across wheelbase
  const hFront = getGroundHeightAt(state.x + newFwdX * 1.6, state.z + newFwdZ * 1.6, state.y).y;
  const hRear = getGroundHeightAt(state.x - newFwdX * 1.6, state.z - newFwdZ * 1.6, state.y).y;
  const targetSlope = Math.atan2(hRear - hFront, 3.2);
  state.slopePitch += (targetSlope - state.slopePitch) * Math.min(1, dt * 15);
}
