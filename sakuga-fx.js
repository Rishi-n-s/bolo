// ============================================================================
// sakuga-fx.js — Bolo Sakuga VFX Engine (0% Idle CPU, Lag-Free Mobile Safe)
// Renders squash-and-stretch springs, impact bursts, speed lines, lightning,
// emoji showers, and message pops — skips per-keystroke dust for smooth typing.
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
  crimson: "#f15c6d",
  amber: "#fbbf24"
};

class SakugaVFXEngine {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.particles = [];
    this.rafId = null;
    this.lastTime = 0;

    if (!REDUCED_MOTION && typeof document !== "undefined") {
      this.bindGlobalDelegation();
    }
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
    } else if (p.kind === "crystal") {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      p.rot += p.vRot * dt;
      const s = p.size * (1 - t * 0.5);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.65, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.65, 0);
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
      const scale = t < 0.2 ? 0.6 + (t / 0.2) * 0.6 : 1.2 - (t - 0.2) * 0.2;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(scale, scale);
      ctx.font = "800 14px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3.5;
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
    } else if (p.kind === "emoji") {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      p.rot += p.vRot * dt;
      const sc = t < 0.15 ? 0.5 + (t / 0.15) * 0.7 : 1.2 - t * 0.35;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(sc, sc);
      ctx.font = `${p.size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.emoji, 0, 0);
    }

    ctx.restore();
  }

  squashElement(el, heavy = false) {
    if (REDUCED_MOTION || !el || !el.animate) return;
    const keyframes = heavy
      ? [
          { transform: "scale(1, 1)" },
          { transform: "scale(1.12, 0.84)" },
          { transform: "scale(0.94, 1.08)" },
          { transform: "scale(1, 1)" }
        ]
      : [
          { transform: "scale(1, 1)" },
          { transform: "scale(1.07, 0.9)" },
          { transform: "scale(0.97, 1.04)" },
          { transform: "scale(1, 1)" }
        ];

    el.animate(keyframes, {
      duration: heavy ? 300 : 220,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)"
    });
  }

  primaryBurst(x, y, label = "BOOM!", color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    this.particles.push({
      kind: "ring",
      x,
      y,
      rStart: 8,
      rEnd: 56,
      lineWidth: 3.2,
      color,
      life: 0,
      maxLife: 0.34
    });
    for (let i = 0; i < 7; i++) {
      const angle = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.25;
      const speed = 165 + Math.random() * 115;
      this.particles.push({
        kind: "wedge",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 14 + Math.random() * 8,
        width: 4.2,
        color: i % 2 === 0 ? color : PALETTE.slateLight,
        life: 0,
        maxLife: 0.32
      });
    }
    if (label) {
      this.particles.push({
        kind: "sfx",
        x,
        y: y - 22,
        vy: -34,
        rot: (Math.random() - 0.5) * 0.2,
        label,
        color,
        life: 0,
        maxLife: 0.48
      });
    }
    this.startLoop();
  }

  secondaryBurst(x, y, color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    this.particles.push({
      kind: "ring",
      x,
      y,
      rStart: 5,
      rEnd: 30,
      lineWidth: 2,
      color,
      life: 0,
      maxLife: 0.24
    });
    for (let i = 0; i < 4; i++) {
      const angle = (Math.PI * 2 * i) / 4 + Math.random() * 0.5;
      const speed = 95 + Math.random() * 70;
      this.particles.push({
        kind: "wedge",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 10,
        width: 3,
        color,
        life: 0,
        maxLife: 0.22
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
      r: 34,
      baseAngle: -Math.PI * 0.25,
      lineWidth: 3.8,
      color: PALETTE.emeraldBright,
      life: 0,
      maxLife: 0.3
    });
    this.startLoop();
  }

  speedLinesFlash(color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    const count = 18;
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
        const step = 13 + Math.random() * 13;
        const jitter = (Math.random() - 0.5) * 0.85;
        cx += Math.cos(baseAngle + jitter) * step;
        cy += Math.sin(baseAngle + jitter) * step;
        points.push({ x: cx, y: cy });
      }
      this.particles.push({
        kind: "lightning",
        points,
        lineWidth: 2.4,
        color: b % 2 === 0 ? color : PALETTE.emeraldBright,
        life: 0,
        maxLife: 0.25
      });
    }
    this.startLoop();
  }

  floatingEmojiBurst(emoji = "✨", x, y) {
    if (REDUCED_MOTION) return;
    for (let i = 0; i < 5; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
      const speed = 130 + Math.random() * 120;
      this.particles.push({
        kind: "emoji",
        emoji,
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        rot: (Math.random() - 0.5) * 0.4,
        vRot: (Math.random() - 0.5) * 5,
        size: 16 + Math.floor(Math.random() * 6),
        life: 0,
        maxLife: 0.62
      });
    }
    this.secondaryBurst(x, y, PALETTE.amber);
  }

  messagePopBurst(el, isOwn = true) {
    if (REDUCED_MOTION || !el) return;
    this.squashElement(el, false);
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = isOwn ? rect.right - 14 : rect.left + 14;
    const y = rect.top + 14;
    this.ambientAuraPulse(x, y, isOwn ? PALETTE.emeraldBright : PALETTE.emeraldGlow);
  }

  ambientAuraPulse(x, y, color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    for (let i = 0; i < 2; i++) {
      this.particles.push({
        kind: "ring",
        x,
        y,
        rStart: 6 + i * 8,
        rEnd: 34 + i * 16,
        lineWidth: 2.2 - i * 0.6,
        color,
        life: 0,
        maxLife: 0.32 + i * 0.08
      });
    }
    this.startLoop();
  }

  typingDust() {}
  sliderTrail() {}
  progressSpark() {}

  bindGlobalDelegation() {
    document.addEventListener(
      "click",
      (e) => {
        if (!e.target || typeof e.target.closest !== "function") return;
        const btn = e.target.closest(
          "button, .starter-chip, .reaction-btn, .sidebar-tab"
        );
        if (!btn || btn.disabled) return;

        const rect = btn.getBoundingClientRect();
        const cx = e.clientX || rect.left + rect.width / 2;
        const cy = e.clientY || rect.top + rect.height / 2;

        if (
          btn.classList.contains("danger-btn") ||
          btn.classList.contains("hangup") ||
          btn.classList.contains("decline") ||
          btn.classList.contains("call-hangup-pill")
        ) {
          this.squashElement(btn, true);
          this.primaryBurst(cx, cy, "END!", PALETTE.crimson);
        } else if (
          btn.classList.contains("send-btn") ||
          btn.classList.contains("accept") ||
          btn.classList.contains("jump-pill")
        ) {
          this.squashElement(btn, true);
          const lbl =
            btn.id === "send-btn"
              ? "SEND!"
              : btn.classList.contains("accept")
              ? "OK!"
              : "GO!";
          this.primaryBurst(cx, cy, lbl, PALETTE.emeraldBright);
        } else if (btn.classList.contains("poll-vote-btn")) {
          this.squashElement(btn, false);
          this.slashCheckBurst(cx, cy);
        } else if (btn.classList.contains("reaction-btn")) {
          this.squashElement(btn, true);
          const emoji = (btn.dataset.emoji || "✨").trim();
          this.floatingEmojiBurst(emoji, cx, cy);
        } else if (
          btn.id === "header-watch-btn" ||
          btn.id === "call-watch-btn" ||
          btn.id === "start-video-call-btn"
        ) {
          this.squashElement(btn, true);
          this.speedLinesFlash(PALETTE.emeraldGlow);
          this.lightningArcBurst(cx, cy, PALETTE.emeraldGlow);
        } else if (btn.classList.contains("sidebar-tab")) {
          this.squashElement(btn, false);
          this.secondaryBurst(cx, cy, PALETTE.emeraldBright);
        }
      },
      { passive: true }
    );
  }
}

export const sakugaFX = new SakugaVFXEngine();
