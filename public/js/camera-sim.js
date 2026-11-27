/**
 * HTML5 Canvas Bus Entrance Optical Scanner Simulator.
 * Animates passengers boarding through the bus front door and triggers automatic scans.
 */
(function (global) {
  const UNREGISTERED_PROFILES = [
    { name: 'Unregistered Walk-in #1', hair: '#292524', skin: '#e0ac69', jacket: '#64748b' },
    { name: 'Unregistered Walk-in #2', hair: '#451a03', skin: '#f1c27d', jacket: '#475569' },
    { name: 'Unregistered Walk-in #3', hair: '#0f172a', skin: '#8d5524', jacket: '#334155' },
    { name: 'Unregistered Walk-in #4', hair: '#78350f', skin: '#f5d0b5', jacket: '#52525b' },
  ];

  class BusCameraSimulator {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onAutoScan = options.onAutoScan || (async () => null);
      this.getPasses = options.getPasses || (() => []);

      this.passengers = [];
      this.autoStream = false;
      this.lastAutoSpawn = 0;
      this.running = true;
      this.gateState = 'armed'; // armed | valid | no_pass | expired | suspended
      this.gateStateUntil = 0;
      this.scanBeamPhase = 0;
      this.uidCounter = 1;

      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
    }

    setAutoStream(enabled) {
      this.autoStream = Boolean(enabled);
      this.lastAutoSpawn = performance.now() - 2500;
    }

    spawnPassenger(kind = 'valid', specificPass = null) {
      const passes = this.getPasses();
      let pass = specificPass;
      let personMeta = null;

      if (!pass) {
        if (kind === 'valid') {
          const active = passes.filter((p) => p.status === 'active');
          pass = active.length > 0 ? active[Math.floor(Math.random() * active.length)] : null;
        } else if (kind === 'expired') {
          const bad = passes.filter((p) => p.status === 'expired' || p.status === 'suspended');
          pass = bad.length > 0 ? bad[Math.floor(Math.random() * bad.length)] : null;
        }
      }

      if (pass) {
        personMeta = {
          name: pass.holderName,
          hair: pass.avatarHair || '#1e293b',
          skin: pass.avatarSkin || '#e0ac69',
          jacket: pass.jacketColor || '#2563eb',
          hasDigitalDevice: true,
        };
      } else {
        const profile = UNREGISTERED_PROFILES[Math.floor(Math.random() * UNREGISTERED_PROFILES.length)];
        personMeta = {
          name: profile.name,
          hair: profile.hair,
          skin: profile.skin,
          jacket: profile.jacket,
          hasDigitalDevice: false,
        };
      }

      // Space out from rightmost passenger to prevent overlapping in a queue
      const rightMost = this.passengers.reduce((maxX, p) => Math.max(maxX, p.x), 770);
      const startX = Math.max(880, rightMost + 125);

      this.passengers.push({
        uid: this.uidCounter++,
        x: startX,
        y: 300,
        speed: 138,
        walkPhase: Math.random() * Math.PI * 2,
        passId: pass ? pass.id : null,
        personName: personMeta.name,
        hair: personMeta.hair,
        skin: personMeta.skin,
        jacket: personMeta.jacket,
        hasDigitalDevice: personMeta.hasDigitalDevice,
        scanned: false,
        scanning: false,
        pauseUntil: 0,
        scanResult: null,
        scanHeadline: '',
      });
    }

    spawnCrowd(count = 3) {
      const modes = ['valid', 'no_pass', 'valid', 'expired'];
      for (let i = 0; i < count; i++) {
        const pick = modes[(i + Math.floor(Math.random() * modes.length)) % modes.length];
        this.spawnPassenger(pick);
      }
    }

    _loop(now) {
      if (!this.running) return;
      if (!this._lastTime) this._lastTime = now;
      const dt = Math.min(0.05, (now - this._lastTime) / 1000);
      this._lastTime = now;

      this.update(dt, now);
      this.render(now);
      requestAnimationFrame(this._loop);
    }

    update(dt, now) {
      this.scanBeamPhase += dt * 3.4;

      if (this.autoStream && now - this.lastAutoSpawn > 3600 && this.passengers.length < 4) {
        this.lastAutoSpawn = now;
        const r = Math.random();
        const kind = r < 0.56 ? 'valid' : (r < 0.84 ? 'no_pass' : 'expired');
        this.spawnPassenger(kind);
      }

      if (now > this.gateStateUntil) {
        this.gateState = 'armed';
      }

      for (const p of this.passengers) {
        if (now < p.pauseUntil) continue;
        p.x -= p.speed * dt;
        p.walkPhase += dt * 9;

        // Trigger auto-scan when entering the optical gate zone [350..470]
        if (!p.scanned && !p.scanning && p.x <= 455 && p.x >= 355) {
          p.scanning = true;
          p.pauseUntil = now + 260;
          this.onAutoScan({
            passId: p.passId,
            personName: p.personName,
            source: 'bus_camera',
          }).then((res) => {
            p.scanned = true;
            p.scanning = false;
            if (res && res.scanEvent) {
              p.scanResult = res.scanEvent.result;
              p.scanHeadline = res.scanEvent.headline;
              this.gateState = res.scanEvent.result;
              this.gateStateUntil = performance.now() + 2600;
              if (p.scanResult !== 'valid') {
                // Brief visual hold on door threshold when passenger has no valid pass
                p.pauseUntil = performance.now() + 1050;
              }
            } else {
              p.scanResult = 'no_pass';
              p.scanHeadline = 'SCAN ERROR';
            }
          }).catch(() => {
            p.scanned = true;
            p.scanning = false;
            p.scanResult = 'no_pass';
            p.scanHeadline = 'OFFLINE';
          });
        }
      }

      this.passengers = this.passengers.filter((p) => p.x > -90);
    }

    render(now) {
      const ctx = this.ctx;
      const w = this.canvas.width;
      const h = this.canvas.height;

      // 1. Background (Bus interior left, boarding platform right)
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, '#09111f');
      bgGrad.addColorStop(0.55, '#0f172a');
      bgGrad.addColorStop(1, '#111c33');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Bus interior cabin wall (left side)
      ctx.fillStyle = '#0c1526';
      ctx.fillRect(0, 56, 330, h - 130);
      // Bus seats silhouette
      ctx.fillStyle = '#162238';
      for (let sx = 35; sx < 260; sx += 95) {
        ctx.beginPath();
        ctx.roundRect(sx, 225, 58, 90, 10);
        ctx.fill();
        ctx.fillStyle = '#1e2f4d';
        ctx.fillRect(sx + 8, 212, 42, 22);
        ctx.fillStyle = '#162238';
      }

      // Platform sky / station backdrop (right side)
      ctx.fillStyle = '#101b30';
      ctx.fillRect(495, 56, w - 495, h - 130);
      // Station shelter pillar
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(685, 80, 18, 295);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(635, 118, 120, 34);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 12px Inter, sans-serif';
      ctx.fillText('BUS STOP • 42-A', 647, 139);

      // Floor & threshold
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 375, w, 85);
      // Yellow safety boarding strip
      ctx.fillStyle = '#eab308';
      ctx.fillRect(320, 375, 185, 8);

      // Optical Scanner Archway (Doorway Frame)
      const archColor = this.gateState === 'valid'
        ? '#10b981'
        : (this.gateState === 'no_pass' ? '#ef4444' : (this.gateState === 'expired' || this.gateState === 'suspended' ? '#f59e0b' : '#38bdf8'));

      // Arch pillars
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(330, 62, 18, 315);
      ctx.fillRect(482, 62, 18, 315);
      ctx.fillRect(324, 52, 182, 28);

      // Glowing scanner LED strip on arch
      ctx.save();
      ctx.strokeStyle = archColor;
      ctx.lineWidth = 3;
      ctx.shadowColor = archColor;
      ctx.shadowBlur = 14;
      ctx.strokeRect(334, 78, 162, 296);
      ctx.restore();

      // Detection zone floor glow + moving scan beam
      const zoneGrad = ctx.createLinearGradient(345, 80, 345, 375);
      zoneGrad.addColorStop(0, `${archColor}33`);
      zoneGrad.addColorStop(1, `${archColor}05`);
      ctx.fillStyle = zoneGrad;
      ctx.fillRect(346, 80, 138, 294);

      const beamY = 95 + ((Math.sin(this.scanBeamPhase) + 1) / 2) * 265;
      ctx.strokeStyle = `${archColor}aa`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(348, beamY);
      ctx.lineTo(482, beamY);
      ctx.stroke();

      // Arch header label
      ctx.fillStyle = archColor;
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OPTICAL AUTO-SCAN ZONE', 415, 70);
      ctx.textAlign = 'left';

      // 2. Draw Boarding Passengers
      for (const p of this.passengers) {
        this._drawPassenger(ctx, p);
      }

      // 3. CCTV Telemetry HUD Overlay
      ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
      ctx.fillRect(12, 12, 315, 30);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 11px ui-monospace, monospace';
      const ts = new Date().toLocaleTimeString();
      ctx.fillText(`CAM-01 FRONT DOOR  •  ${ts}  •  AUTO`, 22, 31);

      // Gate status indicator top-right
      ctx.fillStyle = 'rgba(2, 6, 23, 0.75)';
      ctx.fillRect(w - 225, 12, 213, 30);
      ctx.fillStyle = archColor;
      ctx.font = 'bold 12px ui-monospace, monospace';
      const statusTxt = this.gateState === 'armed'
        ? '● SCANNER ARMED'
        : (this.gateState === 'valid' ? '✓ GATE OPEN • PASS OK' : '✕ ALERT SENT TO ETM');
      ctx.fillText(statusTxt, w - 213, 31);
    }

    _drawPassenger(ctx, p) {
      const bob = Math.abs(Math.sin(p.walkPhase)) * 3;
      const legSwing = Math.sin(p.walkPhase) * 9;
      const cx = p.x;
      const baseY = 374;

      ctx.save();
      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(cx, baseY, 22, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Legs
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 6, baseY - 58 - bob);
      ctx.lineTo(cx - 6 - legSwing, baseY - 4);
      ctx.moveTo(cx + 6, baseY - 58 - bob);
      ctx.lineTo(cx + 6 + legSwing, baseY - 4);
      ctx.stroke();

      // Torso / Jacket
      ctx.fillStyle = p.jacket;
      ctx.beginPath();
      ctx.roundRect(cx - 19, baseY - 122 - bob, 38, 68, 12);
      ctx.fill();

      // Digital Pass Phone Glow in hand if holder has digital pass
      if (p.hasDigitalDevice) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 26, baseY - 94 - bob, 11, 18);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(cx - 24, baseY - 92 - bob, 7, 14);
      }

      // Head
      ctx.fillStyle = p.skin;
      ctx.beginPath();
      ctx.arc(cx, baseY - 142 - bob, 17, 0, Math.PI * 2);
      ctx.fill();

      // Hair cap
      ctx.fillStyle = p.hair;
      ctx.beginPath();
      ctx.arc(cx, baseY - 146 - bob, 17, Math.PI, 0);
      ctx.fill();

      // Face features facing left (direction of walking into bus)
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cx - 7, baseY - 142 - bob, 2, 0, Math.PI * 2);
      ctx.fill();

      // Tracking Bounding Box when inside/near scan zone or scanned
      if (p.scanning || p.scanned || (cx < 530 && cx > 280)) {
        const boxColor = !p.scanned
          ? '#38bdf8'
          : (p.scanResult === 'valid' ? '#10b981' : (p.scanResult === 'no_pass' ? '#ef4444' : '#f59e0b'));

        ctx.strokeStyle = boxColor;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(cx - 32, baseY - 170 - bob, 64, 174);

        // Corner ticks
        ctx.fillStyle = boxColor;
        const label = !p.scanned
          ? (p.scanning ? 'SCANNING...' : 'TRACKING')
          : (p.scanResult === 'valid' ? '✓ PASS OK' : (p.scanResult === 'no_pass' ? '✕ NO PASS' : '! EXPIRED'));

        ctx.fillRect(cx - 42, baseY - 194 - bob, 84, 20);
        ctx.fillStyle = '#020617';
        ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, baseY - 180 - bob);

        // Nameplate underneath
        ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
        ctx.fillRect(cx - 64, baseY - 214 - bob, 128, 17);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 10px Inter, sans-serif';
        ctx.fillText(p.personName.slice(0, 20), cx, baseY - 202 - bob);
        ctx.textAlign = 'left';
      }

      ctx.restore();
    }
  }

  global.BusCameraSimulator = BusCameraSimulator;
})(window);
