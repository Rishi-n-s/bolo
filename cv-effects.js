// ============================================================================
// cv-effects.js — Bolo Browser Computer Vision Engine (MediaPipe Tasks Vision)
// Features:
//   1) Background Blur & Virtual Studio Background (ImageSegmenter / Selfie)
//   2) Hand-Gesture Sakuga Triggers (Pure Sakuga VFX on both overlay & stream)
//   3) Face-Tracked Auto-Framing & Anime Sakuga Face Filter (FaceLandmarker)
// Zero overhead when all effects are OFF; lazy-loads MediaPipe on first use.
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
    this.faceFilterEnabled = false;

    this.visionMod = null;
    this.filesetResolver = null;
    this.segmenter = null;
    this.gestureRecognizer = null;
    this.faceLandmarker = null;
    this.loadingPromise = null;

    this.rawTrack = null;
    this.processedStream = null;
    this.processedTrack = null;

    // Hidden DOM-mounted video ensures mobile browsers keep decoding MediaStream frames
    this.sourceVideo = document.createElement("video");
    this.sourceVideo.muted = true;
    this.sourceVideo.playsInline = true;
    this.sourceVideo.autoplay = true;
    this.sourceVideo.setAttribute("aria-hidden", "true");
    this.sourceVideo.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;";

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
    this.streamBursts = []; // In-video VFX bursts visible to both caller & callee

    // Smooth auto-frame viewport state (normalized 0..1)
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
    return (
      this.bgMode !== "none" ||
      this.gesturesEnabled ||
      this.autoFrameEnabled ||
      this.faceFilterEnabled
    );
  }

  async ensureModels() {
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      if (!this.visionMod) {
        this.onStatus("Loading MediaPipe AI…");
        this.visionMod = await import(VISION_BUNDLE_URL);
        this.filesetResolver = await this.visionMod.FilesetResolver.forVisionTasks(
          WASM_ROOT
        );
      }

      if (this.bgMode !== "none" && !this.segmenter) {
        this.onStatus("Loading background AI…");
        // Use CPU delegate for ImageSegmenter so getAsFloat32Array() never hits WebGL readback issues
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
        this.onStatus("Loading gesture AI…");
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

      if ((this.autoFrameEnabled || this.faceFilterEnabled) && !this.faceLandmarker) {
        this.onStatus("Loading face AI…");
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

      this.onStatus(this.hasAnyEffect() ? "CV Active" : "Off");
    })();

    try {
      await this.loadingPromise;
    } finally {
      this.loadingPromise = null;
    }
  }

  async attachRawTrack(rawVideoTrack) {
    this.rawTrack = rawVideoTrack || null;
    if (!this.rawTrack) {
      this.stopLoop();
      return null;
    }

    this.ensureVideoMounted();
    const stream = new MediaStream([this.rawTrack]);
    this.sourceVideo.srcObject = stream;
    await this.sourceVideo.play().catch(() => {});

    if (!this.hasAnyEffect()) {
      this.stopLoop();
      return this.rawTrack;
    }

    await this.ensureModels();
    this.startLoop();
    return this.getOutputTrack();
  }

  async setOptions(nextOpts = {}) {
    if ("bgMode" in nextOpts) this.bgMode = nextOpts.bgMode;
    if ("gesturesEnabled" in nextOpts) this.gesturesEnabled = Boolean(nextOpts.gesturesEnabled);
    if ("autoFrameEnabled" in nextOpts) this.autoFrameEnabled = Boolean(nextOpts.autoFrameEnabled);
    if ("faceFilterEnabled" in nextOpts) this.faceFilterEnabled = Boolean(nextOpts.faceFilterEnabled);

    if (!this.hasAnyEffect()) {
      this.stopLoop();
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
      const scale = Math.min(1, 480 / Math.max(vw, vh));
      this.canvas.width = Math.max(160, Math.round(vw * scale));
      this.canvas.height = Math.max(120, Math.round(vh * scale));
      // Paint initial frame immediately so stream starts non-empty
      if (this.sourceVideo.readyState >= 2) {
        this.ctx.drawImage(this.sourceVideo, 0, 0, this.canvas.width, this.canvas.height);
      }
      this.processedStream = this.canvas.captureStream(20);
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
    this.faceFilterEnabled = false;
  }

  processFrame() {
    const vid = this.sourceVideo;
    if (!vid || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;

    const nowPerf = performance.now();
    // Cap CV processing to ~20fps (48ms) so mobile CPU/GPU stays smooth
    if (nowPerf - this.lastProcessMs < 48) return;
    const dt = Math.min(0.1, Math.max(0.016, (nowPerf - (this.lastProcessMs || nowPerf)) / 1000));
    this.lastProcessMs = nowPerf;
    this.frameCount += 1;

    const vw = vid.videoWidth;
    const vh = vid.videoHeight;
    const capScale = Math.min(1, 480 / Math.max(vw, vh));
    const w = Math.max(160, Math.round(vw * capScale));
    const h = Math.max(120, Math.round(vh * capScale));

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.fgCanvas.width = w;
      this.fgCanvas.height = h;
      this.blurCanvas.width = Math.max(80, Math.round(w * 0.25));
      this.blurCanvas.height = Math.max(60, Math.round(h * 0.25));
    }

    let faceResult = null;
    if ((this.autoFrameEnabled || this.faceFilterEnabled) && this.faceLandmarker) {
      try {
        faceResult = this.faceLandmarker.detectForVideo(vid, this.nextTimestamp());
      } catch {
        // Ignore transient frame errors
      }
    }

    // Update smooth auto-frame crop
    if (this.autoFrameEnabled && faceResult && faceResult.faceLandmarks && faceResult.faceLandmarks[0]) {
      const lm = faceResult.faceLandmarks[0];
      let minX = 1, maxX = 0, minY = 1, maxY = 0;
      for (let i = 0; i < lm.length; i += 4) {
        const pt = lm[i];
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      const targetCx = Math.min(0.75, Math.max(0.25, (minX + maxX) / 2));
      const targetCy = Math.min(0.72, Math.max(0.28, (minY + maxY) / 2));
      const faceH = Math.max(0.15, maxY - minY);
      const targetScale = Math.min(1.55, Math.max(1.0, 0.42 / faceH));
      this.crop.cx += (targetCx - this.crop.cx) * 0.12;
      this.crop.cy += (targetCy - this.crop.cy) * 0.12;
      this.crop.scale += (targetScale - this.crop.scale) * 0.1;
    } else {
      this.crop.cx += (0.5 - this.crop.cx) * 0.1;
      this.crop.cy += (0.5 - this.crop.cy) * 0.1;
      this.crop.scale += (1 - this.crop.scale) * 0.1;
    }

    // 1. Background Segmentation (Blur or Virtual Studio)
    if (this.bgMode !== "none" && this.segmenter) {
      let seg = null;
      let drewSegmented = false;
      try {
        seg = this.segmenter.segmentForVideo(vid, this.nextTimestamp());
        const mask = seg && seg.confidenceMasks && seg.confidenceMasks[0];
        if (mask) {
          this.renderSegmentedFrame(vid, mask, w, h);
          drewSegmented = true;
        }
      } catch {
        // Fallback below if segmentation failed
      } finally {
        if (seg && typeof seg.close === "function") {
          try {
            seg.close();
          } catch {
            // Ignore close warning
          }
        }
      }
      if (!drewSegmented) {
        this.drawCroppedVideo(this.ctx, vid, w, h);
      }
    } else {
      this.drawCroppedVideo(this.ctx, vid, w, h);
    }

    // 2. Face-Tracked Anime Sakuga Filter
    if (this.faceFilterEnabled && faceResult && faceResult.faceLandmarks && faceResult.faceLandmarks[0]) {
      this.drawAnimeFaceFX(this.ctx, faceResult.faceLandmarks[0], w, h, nowPerf);
    }

    // 3. Hand-Gesture Sakuga Recognition (run every 5th frame ~4Hz)
    if (this.gesturesEnabled && this.gestureRecognizer && this.frameCount % 5 === 0) {
      try {
        const gRes = this.gestureRecognizer.recognizeForVideo(vid, this.nextTimestamp());
        const top = gRes && gRes.gestures && gRes.gestures[0] && gRes.gestures[0][0];
        const handLm = gRes && gRes.landmarks && gRes.landmarks[0];
        if (top && top.score >= 0.58 && GESTURE_MAP[top.categoryName]) {
          const last = this.lastGestureAt.get(top.categoryName) || 0;
          if (nowPerf - last > 1600) {
            this.lastGestureAt.set(top.categoryName, nowPerf);
            const anchor = handLm && handLm[9] ? this.mapPoint(handLm[9], w, h) : { x: w * 0.5, y: h * 0.5 };
            this.triggerGestureSakuga(GESTURE_MAP[top.categoryName], anchor, w, h);
          }
        }
      } catch {
        // Ignore transient gesture errors
      }
    }

    // 4. Render active in-stream Sakuga VFX bursts (so both caller & callee see them!)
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
      const alpha = conf <= 0.32 ? 0 : conf >= 0.68 ? 255 : Math.round(((conf - 0.32) / 0.36) * 255);
      const idx = i * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
    this.maskCtx.putImageData(this.maskImageData, 0, 0);

    // Draw background (quarter-res downscale + blur for fast, deep bokeh)
    const ctx = this.ctx;
    ctx.save();
    if (this.bgMode === "blur") {
      const bw = this.blurCanvas.width || Math.max(80, Math.round(w * 0.25));
      const bh = this.blurCanvas.height || Math.max(60, Math.round(h * 0.25));
      this.blurCtx.save();
      this.blurCtx.filter = "blur(5px)";
      this.drawCroppedVideo(this.blurCtx, vid, bw, bh);
      this.blurCtx.filter = "none";
      this.blurCtx.restore();
      ctx.drawImage(this.blurCanvas, 0, 0, w, h);
    } else {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, "#091310");
      grad.addColorStop(0.55, "#123126");
      grad.addColorStop(1, "#081014");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "rgba(37, 211, 102, 0.2)";
      ctx.lineWidth = 1.5;
      for (let gx = 0; gx < w; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Composite foreground person using mask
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

  mapPoint(pt, w, h) {
    const s = this.crop.scale;
    if (s <= 1.01) return { x: pt.x * w, y: pt.y * h };
    const sw = 1 / s;
    const sh = 1 / s;
    const sx = Math.min(1 - sw, Math.max(0, this.crop.cx - sw / 2));
    const sy = Math.min(1 - sh, Math.max(0, this.crop.cy - sh / 2));
    return {
      x: ((pt.x - sx) / sw) * w,
      y: ((pt.y - sy) / sh) * h
    };
  }

  drawAnimeFaceFX(ctx, lm, w, h, nowMs) {
    const leftEye = this.mapPoint(lm[33], w, h);
    const rightEye = this.mapPoint(lm[263], w, h);
    const leftEyeInner = this.mapPoint(lm[133], w, h);
    const rightEyeInner = this.mapPoint(lm[362], w, h);
    const forehead = this.mapPoint(lm[10], w, h);
    const leftCheek = this.mapPoint(lm[116], w, h);
    const rightCheek = this.mapPoint(lm[345], w, h);

    const eyeDist = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y) || 60;
    const angle = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);
    const pulse = 0.82 + Math.sin(nowMs * 0.008) * 0.22;

    ctx.save();

    // 1.Sakuga Cyber Visor / Energy Scouter across eyes
    const midEyeX = (leftEye.x + rightEye.x) / 2;
    const midEyeY = (leftEye.y + rightEye.y) / 2;
    ctx.save();
    ctx.translate(midEyeX, midEyeY);
    ctx.rotate(angle);
    ctx.strokeStyle = "#25d366";
    ctx.fillStyle = "rgba(37, 211, 102, 0.16)";
    ctx.shadowColor = "#25d366";
    ctx.shadowBlur = 12;
    ctx.lineWidth = Math.max(2, eyeDist * 0.035);
    const vw = eyeDist * 1.55;
    const vh = eyeDist * 0.42;
    ctx.beginPath();
    ctx.roundRect(-vw / 2, -vh / 2, vw, vh, vh * 0.35);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 2. Eye Corner Sakuga Glints
    for (const eyePt of [leftEyeInner, rightEyeInner]) {
      this.drawKiraStar(ctx, eyePt.x, eyePt.y - eyeDist * 0.04, eyeDist * 0.13 * pulse, "#53bdeb", "#25d366");
    }

    // 3. Manga Cheek Energy Slash Lines
    ctx.strokeStyle = "rgba(251, 191, 36, 0.9)";
    ctx.lineWidth = Math.max(2, eyeDist * 0.036);
    ctx.lineCap = "round";
    for (const cheek of [leftCheek, rightCheek]) {
      for (let i = -1; i <= 1; i++) {
        const ox = cheek.x + i * (eyeDist * 0.09);
        const oy = cheek.y + eyeDist * 0.04;
        ctx.beginPath();
        ctx.moveTo(ox - eyeDist * 0.035, oy + eyeDist * 0.055);
        ctx.lineTo(ox + eyeDist * 0.035, oy - eyeDist * 0.055);
        ctx.stroke();
      }
    }

    // 4. Forehead Kira Crown Sparkle
    this.drawKiraStar(ctx, forehead.x, forehead.y - eyeDist * 0.26, eyeDist * 0.22 * pulse, "#25d366", "#53bdeb");

    ctx.restore();
  }

  drawKiraStar(ctx, sx, sy, sr, fill, glow) {
    ctx.save();
    ctx.fillStyle = fill;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(sx, sy - sr);
    ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
    ctx.quadraticCurveTo(sx, sy, sx - sr, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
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

      // Shockwave rings around hand position
      ctx.strokeStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 12;
      ctx.lineWidth = Math.max(1.5, 5 * (1 - t));
      ctx.beginPath();
      ctx.arc(b.x, b.y, 14 + ease * Math.min(w, h) * 0.34, 0, Math.PI * 2);
      ctx.stroke();

      // Radial anime wedges / lightning rays
      for (let r = 0; r < 10; r++) {
        const ang = (Math.PI * 2 * r) / 10 + b.seed;
        const r1 = 16 + ease * 42;
        const r2 = r1 + (28 + (r % 2) * 18) * (1 - t * 0.5);
        ctx.lineWidth = Math.max(1.5, 3.5 * (1 - t));
        ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(ang) * r1, b.y + Math.sin(ang) * r1);
        ctx.lineTo(b.x + Math.cos(ang) * r2, b.y + Math.sin(ang) * r2);
        ctx.stroke();
      }

      // Edge anime speed lines
      const cx = w / 2;
      const cy = h / 2;
      const maxR = Math.hypot(cx, cy);
      for (let s = 0; s < 16; s++) {
        const ang = (Math.PI * 2 * s) / 16 + b.seed * 0.5;
        const inR = maxR * (0.58 + (1 - ease) * 0.2);
        ctx.lineWidth = 2 * (1 - t);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * inR, cy + Math.sin(ang) * inR);
        ctx.lineTo(cx + Math.cos(ang) * maxR, cy + Math.sin(ang) * maxR);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  triggerGestureSakuga(gesture, anchor, w, h) {
    // 1. Add in-stream Sakuga burst on the outgoing WebRTC canvas (friend sees it too!)
    this.streamBursts.push({
      x: anchor ? anchor.x : w * 0.5,
      y: anchor ? anchor.y : h * 0.5,
      color: gesture.color || "#25d366",
      seed: Math.random() * Math.PI,
      life: 0,
      maxLife: 0.65
    });

    // 2. Trigger crisp full-screen Sakuga VFX + comic lettering locally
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
