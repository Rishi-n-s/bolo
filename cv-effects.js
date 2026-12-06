// ============================================================================
// cv-effects.js — Fast Lightweight Video Call Computer Vision (MediaPipe)
// Features:
//   1) Background Blur & Virtual Studio Background (192x144 fast mask)
//   2) Hand-Gesture Detection (Lightweight clean status badge, zero anime lag)
//   3) Smooth Face Auto-Framing
// Zero overhead (no video decode, no RAF loop) when all options are OFF.
// ============================================================================

import { sakugaFX } from "./sakuga-fx.js";

const VISION_BUNDLE_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
const WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";

const MODELS = {
  segmenter:
    "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
  gesture:
    "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
  face:
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
};

const GESTURE_MAP = {
  Thumb_Up: { fx: "nice", label: "NICE!", color: "#25d366" },
  Victory: { fx: "peace", label: "PEACE!", color: "#53bdeb" },
  Open_Palm: { fx: "hey", label: "HEY!", color: "#25d366" },
  ILoveYou: { fx: "lightning", label: "VIBE!", color: "#53bdeb" },
  Closed_Fist: { fx: "speed", label: "POWER!", color: "#fbbf24" }
};

async function createTaskWithFallback(TaskClass, resolver, buildOpts) {
  try {
    return await TaskClass.createFromOptions(resolver, buildOpts("GPU"));
  } catch {
    return await TaskClass.createFromOptions(resolver, buildOpts("CPU"));
  }
}

export class VideoCVProcessor {
  constructor({ onStatus, onGestureDetected } = {}) {
    this.onStatus = onStatus || (() => {});
    this.onGestureDetected = onGestureDetected || (() => {});

    this.bgMode = "none"; // "none" | "blur" | "studio"
    this.gesturesEnabled = false;
    this.autoFrameEnabled = false;

    this.visionMod = null;
    this.filesetResolver = null;
    this.segmenter = null;
    this.gestureRecognizer = null;
    this.faceLandmarker = null;
    this.loadingPromise = null;

    this.rawTrack = null;
    this.processedStream = null;
    this.processedTrack = null;

    this.sourceVideo = document.createElement("video");
    this.sourceVideo.muted = true;
    this.sourceVideo.playsInline = true;
    this.sourceVideo.autoplay = true;
    this.sourceVideo.setAttribute("aria-hidden", "true");
    this.sourceVideo.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;";

    // Tiny 192x144 AI inference input canvas -> 11x faster MediaPipe mask & landmarking
    this.aiCanvas = document.createElement("canvas");
    this.aiCanvas.width = 192;
    this.aiCanvas.height = 144;
    this.aiCtx = this.aiCanvas.getContext("2d", { willReadFrequently: false });

    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: false });

    this.maskCanvas = document.createElement("canvas");
    this.maskCtx = this.maskCanvas.getContext("2d");
    this.maskImageData = null;

    this.blurCanvas = document.createElement("canvas");
    this.blurCtx = this.blurCanvas.getContext("2d");

    this.fgCanvas = document.createElement("canvas");
    this.fgCtx = this.fgCanvas.getContext("2d");

    this.rafId = null;
    this.lastProcessMs = 0;
    this.lastTimestampMs = 0;
    this.lastGestureAt = new Map();
    this.streamBursts = [];

    this.crop = { cx: 0.5, cy: 0.5, scale: 1 };
    this.frameCount = 0;
  }

  ensureVideoMounted() {
    if (typeof document !== "undefined" && document.body && !this.sourceVideo.parentNode) {
      document.body.appendChild(this.sourceVideo);
    }
  }

  nextTimestamp() {
    const now = Math.floor(performance.now());
    this.lastTimestampMs = Math.max(this.lastTimestampMs + 1, now);
    return this.lastTimestampMs;
  }

  hasAnyEffect() {
    return this.bgMode !== "none" || this.gesturesEnabled || this.autoFrameEnabled;
  }

  async ensureModels() {
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      if (!this.visionMod) {
        this.onStatus("Loading AI…");
        this.visionMod = await import(VISION_BUNDLE_URL);
        this.filesetResolver = await this.visionMod.FilesetResolver.forVisionTasks(WASM_ROOT);
      }

      if (this.bgMode !== "none" && !this.segmenter) {
        this.onStatus("Loading Blur AI…");
        this.segmenter = await this.visionMod.ImageSegmenter.createFromOptions(
          this.filesetResolver,
          {
            baseOptions: { modelAssetPath: MODELS.segmenter, delegate: "CPU" },
            runningMode: "VIDEO",
            outputCategoryMask: false,
            outputConfidenceMasks: true
          }
        );
      }

      if (this.gesturesEnabled && !this.gestureRecognizer) {
        this.onStatus("Loading Gesture AI…");
        this.gestureRecognizer = await createTaskWithFallback(
          this.visionMod.GestureRecognizer,
          this.filesetResolver,
          (delegate) => ({
            baseOptions: { modelAssetPath: MODELS.gesture, delegate },
            runningMode: "VIDEO",
            numHands: 1
          })
        );
      }

      if (this.autoFrameEnabled && !this.faceLandmarker) {
        this.onStatus("Loading Face AI…");
        this.faceLandmarker = await createTaskWithFallback(
          this.visionMod.FaceLandmarker,
          this.filesetResolver,
          (delegate) => ({
            baseOptions: { modelAssetPath: MODELS.face, delegate },
            runningMode: "VIDEO",
            numFaces: 1
          })
        );
      }

      this.onStatus(this.hasAnyEffect() ? "Active" : "Off");
    })();

    try {
      await this.loadingPromise;
    } finally {
      this.loadingPromise = null;
    }
  }

  async attachRawTrack(rawVideoTrack) {
    this.rawTrack = rawVideoTrack || null;
    if (!this.rawTrack || !this.hasAnyEffect()) {
      this.stopLoop();
      return this.rawTrack;
    }

    this.ensureVideoMounted();
    this.sourceVideo.srcObject = new MediaStream([this.rawTrack]);
    await this.sourceVideo.play().catch(() => {});

    await this.ensureModels();
    this.startLoop();
    return this.getOutputTrack();
  }

  async setOptions(nextOpts = {}) {
    if ("bgMode" in nextOpts) this.bgMode = nextOpts.bgMode;
    if ("gesturesEnabled" in nextOpts) this.gesturesEnabled = Boolean(nextOpts.gesturesEnabled);
    if ("autoFrameEnabled" in nextOpts) this.autoFrameEnabled = Boolean(nextOpts.autoFrameEnabled);

    if (!this.hasAnyEffect()) {
      this.stopLoop();
      this.sourceVideo.srcObject = null;
      this.onStatus("Off");
      return this.rawTrack;
    }

    if (this.rawTrack) {
      this.ensureVideoMounted();
      if (!this.sourceVideo.srcObject) {
        this.sourceVideo.srcObject = new MediaStream([this.rawTrack]);
      }
      await this.sourceVideo.play().catch(() => {});
    }

    await this.ensureModels();
    if (this.rawTrack) {
      this.startLoop();
      return this.getOutputTrack();
    }
    return null;
  }

  getOutputTrack() {
    if (!this.hasAnyEffect()) return this.rawTrack;
    if (!this.processedStream || !this.processedTrack || this.processedTrack.readyState === "ended") {
      const vw = this.sourceVideo.videoWidth || 640;
      const vh = this.sourceVideo.videoHeight || 480;
      const scale = Math.min(1, 360 / Math.max(vw, vh));
      this.canvas.width = Math.max(160, Math.round(vw * scale));
      this.canvas.height = Math.max(120, Math.round(vh * scale));
      if (this.sourceVideo.readyState >= 2) {
        this.ctx.drawImage(this.sourceVideo, 0, 0, this.canvas.width, this.canvas.height);
      }
      this.processedStream = this.canvas.captureStream(16);
      this.processedTrack = this.processedStream.getVideoTracks()[0] || null;
    }
    return this.processedTrack || this.rawTrack;
  }

  startLoop() {
    if (this.rafId) return;
    const tick = () => {
      this.rafId = requestAnimationFrame(tick);
      this.processFrame();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.processedTrack) {
      try {
        this.processedTrack.stop();
      } catch {
        // Ignore
      }
      this.processedTrack = null;
      this.processedStream = null;
    }
    this.streamBursts = [];
    this.crop = { cx: 0.5, cy: 0.5, scale: 1 };
  }

  dispose() {
    this.stopLoop();
    this.sourceVideo.srcObject = null;
    this.rawTrack = null;
    this.bgMode = "none";
    this.gesturesEnabled = false;
    this.autoFrameEnabled = false;
  }

  processFrame() {
    const vid = this.sourceVideo;
    if (!vid || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;

    const nowPerf = performance.now();
    // ~16fps (62ms) keeps WebRTC + mobile CPU ultra-light and responsive
    if (nowPerf - this.lastProcessMs < 62) return;
    const dt = Math.min(0.1, Math.max(0.016, (nowPerf - (this.lastProcessMs || nowPerf)) / 1000));
    this.lastProcessMs = nowPerf;
    this.frameCount += 1;

    const vw = vid.videoWidth;
    const vh = vid.videoHeight;
    const capScale = Math.min(1, 360 / Math.max(vw, vh));
    const w = Math.max(160, Math.round(vw * capScale));
    const h = Math.max(120, Math.round(vh * capScale));

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.fgCanvas.width = w;
      this.fgCanvas.height = h;
      this.blurCanvas.width = Math.max(64, Math.round(w * 0.22));
      this.blurCanvas.height = Math.max(48, Math.round(h * 0.22));
    }

    // Draw downscaled 192x144 frame for ultra-fast AI inference
    this.aiCtx.drawImage(vid, 0, 0, this.aiCanvas.width, this.aiCanvas.height);

    // 1. Face Auto-Framing (run every 2nd frame — smooth lerp fills between)
    if (this.autoFrameEnabled && this.faceLandmarker && this.frameCount % 2 === 0) {
      try {
        const faceResult = this.faceLandmarker.detectForVideo(this.aiCanvas, this.nextTimestamp());
        const lm = faceResult && faceResult.faceLandmarks && faceResult.faceLandmarks[0];
        if (lm) {
          let minX = 1, maxX = 0, minY = 1, maxY = 0;
          for (let i = 0; i < lm.length; i += 6) {
            const pt = lm[i];
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.y > maxY) maxY = pt.y;
          }
          const targetCx = Math.min(0.75, Math.max(0.25, (minX + maxX) / 2));
          const targetCy = Math.min(0.72, Math.max(0.28, (minY + maxY) / 2));
          const faceH = Math.max(0.16, maxY - minY);
          const targetScale = Math.min(1.5, Math.max(1.0, 0.42 / faceH));
          this.crop.cx += (targetCx - this.crop.cx) * 0.18;
          this.crop.cy += (targetCy - this.crop.cy) * 0.18;
          this.crop.scale += (targetScale - this.crop.scale) * 0.14;
        }
      } catch {
        // Ignore transient frame errors
      }
    } else if (!this.autoFrameEnabled) {
      this.crop.cx = 0.5;
      this.crop.cy = 0.5;
      this.crop.scale = 1;
    }

    // 2. Background Segmentation (192x144 mask = 27k floats -> < 0.5ms!)
    if (this.bgMode !== "none" && this.segmenter) {
      let seg = null;
      let drewSegmented = false;
      try {
        seg = this.segmenter.segmentForVideo(this.aiCanvas, this.nextTimestamp());
        const mask = seg && seg.confidenceMasks && seg.confidenceMasks[0];
        if (mask) {
          this.renderSegmentedFrame(vid, mask, w, h);
          drewSegmented = true;
        }
      } catch {
        // Fallback below
      } finally {
        if (seg && typeof seg.close === "function") {
          try {
            seg.close();
          } catch {
            // Ignore
          }
        }
      }
      if (!drewSegmented) {
        this.drawCroppedVideo(this.ctx, vid, w, h);
      }
    } else {
      this.drawCroppedVideo(this.ctx, vid, w, h);
    }

    // 3. Hand-Gesture Anime Sakuga VFX Recognition (every 5th frame ~3Hz)
    if (this.gesturesEnabled && this.gestureRecognizer && this.frameCount % 5 === 0) {
      try {
        const gRes = this.gestureRecognizer.recognizeForVideo(this.aiCanvas, this.nextTimestamp());
        const top = gRes && gRes.gestures && gRes.gestures[0] && gRes.gestures[0][0];
        const handLm = gRes && gRes.landmarks && gRes.landmarks[0];
        if (top && top.score >= 0.58 && GESTURE_MAP[top.categoryName]) {
          const last = this.lastGestureAt.get(top.categoryName) || 0;
          if (nowPerf - last > 1600) {
            this.lastGestureAt.set(top.categoryName, nowPerf);
            const anchor =
              handLm && handLm[9]
                ? { x: handLm[9].x * w, y: handLm[9].y * h }
                : { x: w * 0.5, y: h * 0.5 };
            this.triggerGestureSakuga(GESTURE_MAP[top.categoryName], anchor, w, h);
          }
        }
      } catch {
        // Ignore
      }
    }

    if (this.streamBursts.length > 0) {
      this.renderStreamBursts(this.ctx, w, h, dt);
    }
  }

  drawCroppedVideo(targetCtx, vid, w, h) {
    const s = this.crop.scale;
    if (s <= 1.01) {
      targetCtx.drawImage(vid, 0, 0, w, h);
      return;
    }
    const sw = vid.videoWidth / s;
    const sh = vid.videoHeight / s;
    const sx = Math.min(vid.videoWidth - sw, Math.max(0, this.crop.cx * vid.videoWidth - sw / 2));
    const sy = Math.min(vid.videoHeight - sh, Math.max(0, this.crop.cy * vid.videoHeight - sh / 2));
    targetCtx.drawImage(vid, sx, sy, sw, sh, 0, 0, w, h);
  }

  renderSegmentedFrame(vid, confidenceMask, w, h) {
    const mW = confidenceMask.width;
    const mH = confidenceMask.height;
    const floats = confidenceMask.getAsFloat32Array();

    if (
      this.maskCanvas.width !== mW ||
      this.maskCanvas.height !== mH ||
      !this.maskImageData
    ) {
      this.maskCanvas.width = mW;
      this.maskCanvas.height = mH;
      this.maskImageData = this.maskCtx.createImageData(mW, mH);
    }
    const data = this.maskImageData.data;
    for (let i = 0; i < floats.length; i++) {
      const conf = floats[i];
      const alpha = conf <= 0.35 ? 0 : conf >= 0.65 ? 255 : ((conf - 0.35) * 850) | 0;
      const idx = i * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
    this.maskCtx.putImageData(this.maskImageData, 0, 0);

    const ctx = this.ctx;
    if (this.bgMode === "blur") {
      const bw = this.blurCanvas.width;
      const bh = this.blurCanvas.height;
      this.blurCtx.filter = "blur(4px)";
      this.drawCroppedVideo(this.blurCtx, vid, bw, bh);
      this.blurCtx.filter = "none";
      ctx.drawImage(this.blurCanvas, 0, 0, w, h);
    } else {
      ctx.fillStyle = "#111b17";
      ctx.fillRect(0, 0, w, h);
    }

    const fg = this.fgCtx;
    fg.save();
    fg.clearRect(0, 0, w, h);
    this.drawCroppedVideo(fg, vid, w, h);
    fg.globalCompositeOperation = "destination-in";
    if (this.crop.scale <= 1.01) {
      fg.drawImage(this.maskCanvas, 0, 0, w, h);
    } else {
      const s = this.crop.scale;
      const sw = mW / s;
      const sh = mH / s;
      const sx = Math.min(mW - sw, Math.max(0, this.crop.cx * mW - sw / 2));
      const sy = Math.min(mH - sh, Math.max(0, this.crop.cy * mH - sh / 2));
      fg.drawImage(this.maskCanvas, sx, sy, sw, sh, 0, 0, w, h);
    }
    fg.restore();

    ctx.drawImage(this.fgCanvas, 0, 0, w, h);
  }

  renderStreamBursts(ctx, w, h, dt) {
    for (let i = this.streamBursts.length - 1; i >= 0; i--) {
      const b = this.streamBursts[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.streamBursts.splice(i, 1);
        continue;
      }
      const t = b.life / b.maxLife;
      const ease = 1 - Math.pow(1 - t, 3);
      const alpha = Math.max(0, 1 - Math.pow(t, 1.5));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = Math.max(1.5, 4 * (1 - t));
      ctx.beginPath();
      ctx.arc(b.x, b.y, 12 + ease * Math.min(w, h) * 0.34, 0, Math.PI * 2);
      ctx.stroke();

      for (let r = 0; r < 10; r++) {
        const ang = (Math.PI * 2 * r) / 10 + b.seed;
        const r1 = 14 + ease * 36;
        const r2 = r1 + (24 + (r % 2) * 14) * (1 - t * 0.5);
        ctx.lineWidth = Math.max(1.2, 3 * (1 - t));
        ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(ang) * r1, b.y + Math.sin(ang) * r1);
        ctx.lineTo(b.x + Math.cos(ang) * r2, b.y + Math.sin(ang) * r2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  triggerGestureSakuga(gesture, anchor, w, h) {
    this.streamBursts.push({
      x: anchor ? anchor.x : w * 0.5,
      y: anchor ? anchor.y : h * 0.5,
      color: gesture.color || "#25d366",
      seed: Math.random() * Math.PI,
      life: 0,
      maxLife: 0.6
    });

    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.45;
    if (gesture.fx === "speed") {
      sakugaFX.speedLinesFlash("#21c063");
      sakugaFX.lightningArcBurst(cx, cy, "#fbbf24");
      sakugaFX.primaryBurst(cx, cy, gesture.label, "#fbbf24");
    } else if (gesture.fx === "lightning") {
      sakugaFX.lightningArcBurst(cx, cy, "#53bdeb");
      sakugaFX.ambientAuraPulse(cx, cy, "#53bdeb");
      sakugaFX.primaryBurst(cx, cy, gesture.label, "#53bdeb");
    } else if (gesture.fx === "peace") {
      sakugaFX.speedLinesFlash("#53bdeb");
      sakugaFX.lightningArcBurst(cx, cy, "#53bdeb");
      sakugaFX.primaryBurst(cx, cy, gesture.label, "#53bdeb");
    } else if (gesture.fx === "nice") {
      sakugaFX.slashCheckBurst(cx, cy);
      sakugaFX.ambientAuraPulse(cx, cy, "#25d366");
      sakugaFX.primaryBurst(cx, cy, gesture.label, "#25d366");
    } else {
      sakugaFX.ambientAuraPulse(cx, cy, "#25d366");
      sakugaFX.primaryBurst(cx, cy, gesture.label, "#25d366");
    }
    this.onGestureDetected(gesture);
  }
}
