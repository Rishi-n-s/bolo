// ============================================================================
// sakuga-fx.js — Bolo Sakuga VFX Engine (Inspired by sakuga-vfx.vercel.app)
// Adds anime-style squash-and-stretch spring physics, impact bursts, wedge
// debris, smear clouds, typing dust, slider trails, and progress sparks
// tuned to Bolo's Obsidian Slate + Signal Emerald (#10b981) palette.
// Zero dependencies, 0% idle CPU, respects prefers-reduced-motion.
// ============================================================================

const REDUCED_MOTION =
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const PALETTE = {
  emerald: "#10b981",
  emeraldBright: "#34d399",
  emeraldGlow: "#a7f3d0",
  slateLight: "#e2e8f0",
  slateMuted: "#94a3b8",
  crimson: "#f43f5e",
  crimsonBright: "#fda4af",
  amber: "#fbbf24"
};

class SakugaVFXEngine {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.particles = [];
    this.rafId = null;
    this.lastTime = 0;
    this.lastInputDustMs = 0;
    this.lastSliderTrailMs = 0;

    if (!REDUCED_MOTION) {
      this.mountCanvas();
      this.bindGlobalDelegation();
    }
  }

  mountCanvas() {
    this.canvas = document.createElement("canvas");
    this.canvas.id = "sakuga-vfx-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d");

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(window.innerWidth * dpr);
      this.canvas.height = Math.floor(window.innerHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });
  }

  startLoop() {
    if (this.rafId || REDUCED_MOTION || !this.ctx) return;
    this.lastTime = performance.now();

    const tick = (now) => {
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;

      this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.particles.splice(i, 1);
          continue;
        }
        this.updateAndDrawParticle(p, dt);
      }

      if (this.particles.length > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  updateAndDrawParticle(p, dt) {
    const t = p.life / p.maxLife;
    const easeOut = 1 - Math.pow(1 - t, 3);
    const alpha = Math.max(0, 1 - Math.pow(t, 1.6));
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
    } else if (p.kind === "smoke") {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      const r = p.r * (0.65 + easeOut * 0.85);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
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
      const scale = t < 0.2 ? 0.6 + (t / 0.2) * 0.55 : 1.15 - (t - 0.2) * 0.2;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(scale, scale);
      ctx.font = "800 13px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#0b0f14";
      ctx.strokeText(p.label, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.label, 0, 0);
    }

    ctx.restore();
  }

  // ==========================================================================
  // EFFECT PRESETS (Matching Sakuga VFX Gallery + Bolo Palette)
  // ==========================================================================
  squashElement(el, heavy = false) {
    if (REDUCED_MOTION || !el || !el.animate) return;
    el.classList.add("sk-impact-flash");
    setTimeout(() => el.classList.remove("sk-impact-flash"), 95);

    const keyframes = heavy
      ? [
          { transform: "scale(1, 1)" },
          { transform: "scale(1.14, 0.82)" },
          { transform: "scale(0.92, 1.1)" },
          { transform: "scale(1.03, 0.98)" },
          { transform: "scale(1, 1)" }
        ]
      : [
          { transform: "scale(1, 1)" },
          { transform: "scale(1.08, 0.88)" },
          { transform: "scale(0.96, 1.05)" },
          { transform: "scale(1, 1)" }
        ];

    el.animate(keyframes, {
      duration: heavy ? 360 : 250,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)"
    });
  }

  primaryBurst(x, y, label = "BOOM!", color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;

    // Shockwave ring
    this.particles.push({
      kind: "ring",
      x,
      y,
      rStart: 8,
      rEnd: 54,
      lineWidth: 3.5,
      color,
      life: 0,
      maxLife: 0.34
    });

    // Radial impact wedges
    const wedgeCount = 8;
    for (let i = 0; i < wedgeCount; i++) {
      const angle = (Math.PI * 2 * i) / wedgeCount + (Math.random() - 0.5) * 0.25;
      const speed = 170 + Math.random() * 140;
      this.particles.push({
        kind: "wedge",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 14 + Math.random() * 10,
        width: 4.5,
        color: i % 2 === 0 ? color : PALETTE.slateLight,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.1
      });
    }

    // Smoke puffs
    for (let i = 0; i < 4; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 55;
      this.particles.push({
        kind: "smoke",
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 15,
        r: 7 + Math.random() * 5,
        color: "rgba(148, 163, 184, 0.32)",
        life: 0,
        maxLife: 0.42
      });
    }

    // Anime SFX popup label
    if (label) {
      this.particles.push({
        kind: "sfx",
        x: x + (Math.random() - 0.5) * 20,
        y: y - 22,
        vy: -38,
        rot: (Math.random() - 0.5) * 0.22,
        label,
        color,
        life: 0,
        maxLife: 0.55
      });
    }

    this.startLoop();
  }

  secondaryBurst(x, y, color = PALETTE.emeraldBright) {
    if (REDUCED_MOTION) return;
    for (let i = 0; i < 3; i++) {
      const angle = -Math.PI / 2 + (i - 1) * 0.9 + (Math.random() - 0.5) * 0.2;
      const speed = 110 + Math.random() * 70;
      this.particles.push({
        kind: "wedge",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 10,
        width: 3.5,
        color: i === 1 ? PALETTE.slateLight : color,
        life: 0,
        maxLife: 0.26
      });
    }
    this.startLoop();
  }

  slashCheckBurst(x, y) {
    if (REDUCED_MOTION) return;
    this.particles.push(
      {
        kind: "slash",
        x,
        y,
        r: 22,
        baseAngle: 0,
        lineWidth: 3,
        color: PALETTE.emeraldBright,
        life: 0,
        maxLife: 0.3
      },
      {
        kind: "slash",
        x,
        y,
        r: 22,
        baseAngle: Math.PI,
        lineWidth: 3,
        color: PALETTE.emeraldGlow,
        life: 0,
        maxLife: 0.3
      }
    );

    for (let i = 0; i < 5; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 110;
      this.particles.push({
        kind: "crystal",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 10,
        size: 4 + Math.random() * 2.5,
        color: i % 2 === 0 ? PALETTE.emeraldBright : PALETTE.slateLight,
        life: 0,
        maxLife: 0.45
      });
    }

    this.startLoop();
  }

  typingDust(inputEl) {
    if (REDUCED_MOTION || !inputEl) return;
    const now = performance.now();
    if (now - this.lastInputDustMs < 65) return;
    this.lastInputDustMs = now;

    const rect = inputEl.getBoundingClientRect();
    const x = Math.min(rect.right - 18, rect.left + 18 + (inputEl.value.length * 7) % Math.max(40, rect.width - 40));
    const y = rect.top + rect.height * 0.55;

    for (let i = 0; i < 2; i++) {
      this.particles.push({
        kind: "smoke",
        x,
        y,
        vx: (Math.random() - 0.5) * 45,
        vy: -18 - Math.random() * 28,
        r: 4 + Math.random() * 3,
        color: "rgba(52, 211, 153, 0.28)",
        life: 0,
        maxLife: 0.28
      });
    }
    this.startLoop();
  }

  sliderTrail(sliderEl, isRelease = false) {
    if (REDUCED_MOTION || !sliderEl) return;
    const now = performance.now();
    if (!isRelease && now - this.lastSliderTrailMs < 45) return;
    this.lastSliderTrailMs = now;

    const rect = sliderEl.getBoundingClientRect();
    const min = Number(sliderEl.min || 0);
    const max = Number(sliderEl.max || 100);
    const ratio = max > min ? (Number(sliderEl.value) - min) / (max - min) : 0;
    const x = rect.left + ratio * rect.width;
    const y = rect.top + rect.height / 2;

    if (isRelease) {
      this.secondaryBurst(x, y, PALETTE.emeraldBright);
    } else {
      this.particles.push({
        kind: "smoke",
        x,
        y,
        vx: -25 + (Math.random() - 0.5) * 20,
        vy: -12 - Math.random() * 20,
        r: 5 + Math.random() * 3,
        color: "rgba(16, 185, 129, 0.26)",
        life: 0,
        maxLife: 0.3
      });
      this.startLoop();
    }
  }

  progressSpark(fillEl, pct) {
    if (REDUCED_MOTION || !fillEl) return;
    const rect = fillEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = rect.right;
    const y = rect.top + rect.height / 2;

    if (pct >= 100) {
      this.primaryBurst(x, y, "DONE!", PALETTE.emeraldBright);
    } else {
      this.particles.push({
        kind: "crystal",
        x,
        y,
        vx: (Math.random() - 0.8) * 70,
        vy: -40 - Math.random() * 50,
        rot: 0,
        vRot: 8,
        size: 3.5,
        color: PALETTE.emeraldGlow,
        life: 0,
        maxLife: 0.3
      });
      this.startLoop();
    }
  }

  // ==========================================================================
  // GLOBAL DELEGATION — Hooks All Buttons, Tabs, Inputs, Sliders & Polls
  // ==========================================================================
  bindGlobalDelegation() {
    document.addEventListener(
      "click",
      (e) => {
        const btn = e.target.closest(
          "button, .starter-chip, .reaction-btn, .sidebar-tab, .auth-tab"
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
          btn.classList.contains("primary-btn") ||
          btn.classList.contains("send-btn") ||
          btn.classList.contains("accept") ||
          btn.classList.contains("jump-pill")
        ) {
          this.squashElement(btn, true);
          const lbl =
            btn.id === "send-btn" || btn.id === "voice-send-btn"
              ? "SEND!"
              : btn.classList.contains("accept")
              ? "OK!"
              : "GO!";
          this.primaryBurst(cx, cy, lbl, PALETTE.emeraldBright);
        } else if (btn.classList.contains("poll-vote-btn")) {
          this.squashElement(btn, false);
          this.slashCheckBurst(cx, cy);
        } else if (
          btn.classList.contains("sidebar-tab") ||
          btn.classList.contains("auth-tab")
        ) {
          this.squashElement(btn, false);
          this.secondaryBurst(cx, cy, PALETTE.emeraldBright);
        } else if (btn.classList.contains("reaction-btn")) {
          this.squashElement(btn, true);
          const emoji = (btn.dataset.emoji || "✨").trim();
          this.primaryBurst(cx, cy, emoji, PALETTE.amber);
        } else {
          this.squashElement(btn, false);
          this.secondaryBurst(cx, cy, PALETTE.emeraldBright);
        }
      },
      { passive: true }
    );

    // Typing dust on text inputs & composer
    document.addEventListener(
      "input",
      (e) => {
        const target = e.target;
        if (
          target.tagName === "TEXTAREA" ||
          (target.tagName === "INPUT" &&
            ["text", "email", "search"].includes(target.type))
        ) {
          this.typingDust(target);
        } else if (target.type === "range") {
          this.sliderTrail(target, false);
        }
      },
      { passive: true }
    );

    document.addEventListener(
      "change",
      (e) => {
        if (e.target && e.target.type === "range") {
          this.sliderTrail(e.target, true);
        }
      },
      { passive: true }
    );
  }
}

export const sakugaFX = new SakugaVFXEngine();
