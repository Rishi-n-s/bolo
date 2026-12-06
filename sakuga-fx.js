// ============================================================================
// sakuga-fx.js — On-Demand Sakuga VFX Engine (0% Idle CPU, No Global Listeners)
// Renders anime bursts, speed lines, lightning arcs, and shockwaves ONLY when
// explicitly triggered (e.g. Hand Gestures in calls), then stops RAF cleanly.
// ============================================================================

const REDUCED_MOTION =
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const PALETTE = {
  emerald: "#21c063",
  emeraldBright: "#25d366",
  emeraldGlow: "#53bdeb",
  slateLight: "#e9edef",
  amber: "#fbbf24"
};

class SakugaVFXEngine {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.particles = [];
    this.rafId = null;
    this.lastTime = 0;
  }

  ensureCanvas() {
    if (this.canvas || REDUCED_MOTION || typeof document === "undefined" || !document.body) {
      return Boolean(this.ctx);
    }
    this.canvas = document.createElement("canvas");
    this.canvas.id = "sakuga-vfx-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d");

    const resize = () => {
      if (!this.canvas || !this.ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.canvas.width = Math.floor(window.innerWidth * dpr);
      this.canvas.height = Math.floor(window.innerHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });
    return true;
  }

  startLoop() {
    if (this.rafId || REDUCED_MOTION || !this.ensureCanvas()) return;
    this.lastTime = performance.now();

    const clearFullCanvas = () => {
      if (!this.ctx || !this.canvas) return;
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.restore();
    };

    const tick = (now) => {
      const rawDt = (now - this.lastTime) / 1000;
      const dt = Number.isFinite(rawDt) ? Math.max(0.001, Math.min(rawDt, 0.05)) : 0.016;
      this.lastTime = now;

      clearFullCanvas();

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        if (!(p.life < p.maxLife)) {
          this.particles.splice(i, 1);
          continue;
        }
        try {
          this.drawParticle(p, dt);
        } catch {
          this.particles.splice(i, 1);
        }
      }

      if (this.particles.length > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        clearFullCanvas();
        this.rafId = null;
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  drawParticle(p, dt) {
    const t = p.life / p.maxLife;
    const easeOut = 1 - Math.pow(1 - t, 3);
    const alpha = Math.max(0, 1 - Math.pow(t, 1.5));
    const ctx = this.ctx;

    ctx.save();
    ctx.globalAlpha = alpha;

    if (p.kind === "ring") {
      const r = p.rStart + (p.rEnd - p.rStart) * easeOut;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, p.lineWidth * (1 - t));
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === "wedge") {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      const angle = Math.atan2(p.vy, p.vx);
      const len = p.len * (1 - t * 0.6);
      const halfW = p.width * (1 - t * 0.7);
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(len, 0);
      ctx.lineTo(-len * 0.5, -halfW);
      ctx.lineTo(-len * 0.2, 0);
      ctx.lineTo(-len * 0.5, halfW);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === "slash") {
      const startAngle = p.baseAngle - Math.PI * 0.35;
      const endAngle = startAngle + Math.PI * 0.75 * easeOut;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1.5, p.lineWidth * (1 - t));
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, startAngle, endAngle);
      ctx.stroke();
    } else if (p.kind === "sfx") {
      p.y += p.vy * dt;
      const scale = t < 0.2 ? 0.6 + (t / 0.2) * 0.65 : 1.25 - (t - 0.2) * 0.2;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(scale, scale);
      ctx.font = "800 16px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#0b0f14";
      ctx.strokeText(p.label, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.label, 0, 0);
    } else if (p.kind === "speedline") {
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const maxR = Math.hypot(cx, cy);
      const innerR = maxR * (0.5 + (1 - easeOut) * 0.22);
      const outerR = maxR * 1.05;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.width * (1 - t * 0.6);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(p.angle) * innerR, cy + Math.sin(p.angle) * innerR);
      ctx.lineTo(cx + Math.cos(p.angle) * outerR, cy + Math.sin(p.angle) * outerR);
      ctx.stroke();
    } else if (p.kind === "lightning") {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1.2, p.lineWidth * (1 - t));
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      p.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
    }

    ctx.restore();
  }

  primaryBurst(x, y, label = "BOOM!", color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    this.particles.push({
      kind: "ring",
      x,
      y,
      rStart: 10,
      rEnd: 68,
      lineWidth: 3.5,
      color,
      life: 0,
      maxLife: 0.36
    });
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.25;
      const speed = 180 + Math.random() * 120;
      this.particles.push({
        kind: "wedge",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 16 + Math.random() * 8,
        width: 4.5,
        color: i % 2 === 0 ? color : PALETTE.slateLight,
        life: 0,
        maxLife: 0.34
      });
    }
    if (label) {
      this.particles.push({
        kind: "sfx",
        x,
        y: y - 24,
        vy: -36,
        rot: (Math.random() - 0.5) * 0.2,
        label,
        color,
        life: 0,
        maxLife: 0.52
      });
    }
    this.startLoop();
  }

  slashCheckBurst(x, y) {
    if (REDUCED_MOTION) return;
    this.particles.push({
      kind: "slash",
      x,
      y,
      r: 36,
      baseAngle: -Math.PI * 0.25,
      lineWidth: 4,
      color: PALETTE.emeraldBright,
      life: 0,
      maxLife: 0.32
    });
    this.startLoop();
  }

  speedLinesFlash(color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    const count = 20;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.08;
      this.particles.push({
        kind: "speedline",
        angle,
        width: 1.5 + Math.random() * 2,
        color: i % 3 === 0 ? PALETTE.slateLight : color,
        life: 0,
        maxLife: 0.34
      });
    }
    this.startLoop();
  }

  lightningArcBurst(x, y, color = PALETTE.emeraldGlow) {
    if (REDUCED_MOTION) return;
    for (let b = 0; b < 5; b++) {
      const baseAngle = (Math.PI * 2 * b) / 5 + (Math.random() - 0.5) * 0.4;
      const points = [{ x, y }];
      let cx = x;
      let cy = y;
      for (let s = 1; s <= 5; s++) {
        const step = 14 + Math.random() * 14;
        const jitter = (Math.random() - 0.5) * 0.85;
        cx += Math.cos(baseAngle + jitter) * step;
        cy += Math.sin(baseAngle + jitter) * step;
        points.push({ x: cx, y: cy });
      }
      this.particles.push({
        kind: "lightning",
        points,
        lineWidth: 2.5,
        color: b % 2 === 0 ? color : PALETTE.emeraldBright,
        life: 0,
        maxLife: 0.26
      });
    }
    this.startLoop();
  }

  ambientAuraPulse(x, y, color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    for (let i = 0; i < 2; i++) {
      this.particles.push({
        kind: "ring",
        x,
        y,
        rStart: 8 + i * 10,
        rEnd: 46 + i * 20,
        lineWidth: 2.4 - i * 0.6,
        color,
        life: 0,
        maxLife: 0.34 + i * 0.08
      });
    }
    this.startLoop();
  }

  // No-ops for chat UI so regular typing/clicking stays 0-CPU
  squashElement() {}
  secondaryBurst() {}
  typingDust() {}
  sliderTrail() {}
  progressSpark() {}
  floatingEmojiBurst() {}
  messagePopBurst() {}
}

export const sakugaFX = new SakugaVFXEngine();
