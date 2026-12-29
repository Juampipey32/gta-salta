export class VehiclePhysics {
  constructor(x, z, yaw, getHeightAt, resolveBuildingCollision) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.pitch = 0;
    this.roll = 0;
    this.health = 100;
    this.maxSpeedReached = 0;
    this.skidIntensity = 0;
    this.tune = { power: 1, top: 1, grip: 1, brake: 1 }; // workshop upgrades
    this.getHeightAt = getHeightAt;
    this.resolveBuildingCollision = resolveBuildingCollision;
    this.y = getHeightAt(x, z);
  }

  resetPose(x, z, yaw) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.steerAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.y = this.getHeightAt(x, z);
  }

  // Engine, brakes, steering and tyre grip: what the car wants to do, before anything is moved
  drive(dt, input) {
    // input: { throttle (0..1), brake (0..1), steer (-1..1), handbrake (bool) }
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let vForward = this.vx * fwdX + this.vz * fwdZ;
    let vLateral = this.vx * rightX + this.vz * rightZ;

    // Terrain slope along forward axis
    const hFront = this.getHeightAt(this.x + fwdX * 1.4, this.z + fwdZ * 1.4);
    const hBack = this.getHeightAt(this.x - fwdX * 1.4, this.z - fwdZ * 1.4);
    const slope = Math.max(-0.35, Math.min(0.35, (hFront - hBack) / 2.8));

    // Engine & braking forces (Peugeot 207 Compact 1.6 responsive urban tuning)
    const maxFwd = 39.0 * this.tune.top; // ~140 km/h
    const maxRev = 13.5; // ~48 km/h
    let longAccel = 0;

    if (input.throttle > 0.05) {
      const topFalloff = Math.max(0.15, 1 - Math.max(0, vForward) / maxFwd);
      longAccel += 15.8 * this.tune.power * input.throttle * topFalloff;
    }

    if (input.brake > 0.05) {
      if (vForward > 1.2) {
        longAccel -= 26.0 * this.tune.brake * input.brake; // strong braking
      } else {
        const revFalloff = Math.max(0.15, 1 - Math.max(0, -vForward) / maxRev);
        longAccel -= 10.5 * input.brake * revFalloff; // reverse
      }
    }

    if (input.handbrake) {
      longAccel -= Math.sign(vForward) * Math.min(Math.abs(vForward) * 4.5, 18.0);
    }

    // Slope gravity + rolling drag
    longAccel -= slope * 8.5;
    vForward += longAccel * dt;
    vForward *= Math.exp(-(input.throttle > 0.05 || input.brake > 0.05 ? 0.16 : 0.85) * dt);

    // Handbrake on and nearly stopped: it stays put, also on a slope
    if (input.handbrake && input.throttle < 0.05 && Math.abs(vForward) < 0.9) {
      vForward = 0;
    }

    if (Math.abs(vForward) < 0.08 && input.throttle < 0.05 && input.brake < 0.05) {
      vForward = 0;
    }

    // Steering response
    const targetSteer = input.steer * (0.58 - 0.34 * Math.min(1, Math.abs(vForward) / 34));
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 11.5);

    const speedFactor = Math.min(1, Math.abs(vForward) / 4.0);
    const turnDir = vForward >= -0.2 ? 1 : -1;
    const yawRate = this.steerAngle * 3.15 * speedFactor * turnDir * (input.handbrake ? 1.38 : 1.0);
    // Lateral tire grip (lower grip on handbrake for satisfying GTA drift)
    const latGrip = input.handbrake ? 2.4 : 9.2 * this.tune.grip;
    const vLateral0 = vLateral;
    vLateral *= Math.exp(-latGrip * dt);
    return { vForward, vLateral, vLateral0, latGrip, yawRate, longAccel, slope };
  }

  step(dt, input) {
    const d = this.drive(dt, input);
    const { vForward, vLateral } = d;
    this.yaw += d.yawRate * dt;

    // Recompute world velocity from new orientation
    const nFwdX = -Math.sin(this.yaw);
    const nFwdZ = -Math.cos(this.yaw);
    const nRightX = Math.cos(this.yaw);
    const nRightZ = -Math.sin(this.yaw);

    this.vx = nFwdX * vForward + nRightX * vLateral;
    this.vz = nFwdZ * vForward + nRightZ * vLateral;

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Resolve building collisions
    let impactStrength = 0;
    const col = this.resolveBuildingCollision(this.x, this.z, 1.48);
    if (col.hit) {
      const dx = col.x - this.x;
      const dz = col.z - this.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      const vn = this.vx * nx + this.vz * nz;
      if (vn < 0) {
        impactStrength = Math.abs(vn);
        this.vx -= 1.32 * vn * nx;
        this.vz -= 1.32 * vn * nz;
        this.vx *= 0.78;
        this.vz *= 0.78;
      }
      this.x = col.x;
      this.z = col.z;
    }

    this.y = this.getHeightAt(this.x, this.z);
    if (impactStrength > 5.5) {
      this.health = Math.max(0, this.health - Math.min(22, (impactStrength - 5.0) * 1.1));
    }
    return this.finish(dt, input, d, impactStrength, d.slope * 0.65);
  }

  // Speedometer, body lean, wheels and skid, from what the car just did
  finish(dt, input, { vForward, vLateral, longAccel, yawRate }, impact, slopePitch) {
    this.speed = vForward;
    const kmh = Math.abs(vForward) * 3.6;
    if (kmh > this.maxSpeedReached) this.maxSpeedReached = kmh;

    // Suspension pitch & roll
    const targetPitch = Math.max(-0.06, Math.min(0.06, -longAccel * 0.0022)) + slopePitch;
    const targetRoll = Math.max(-0.08, Math.min(0.08, -yawRate * vForward * 0.0032));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 10);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 10);

    // Wheel rotation
    this.wheelSpin = (vForward * dt) / 0.305;

    // Skid amount for audio & smoke
    this.skidIntensity =
      (input.handbrake && Math.abs(vForward) > 5 ? 0.85 : 0) +
      Math.min(1, Math.abs(vLateral) / 6.5) * 0.9;

    return {
      impact,
      reversing: vForward < -0.5,
      braking: (input.brake > 0.1 && vForward > 0.4) || input.handbrake,
    };
  }
}
