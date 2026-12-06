// ============================================================================
// media-storage.js — Stage 2 Media Upload, Compression & Voice Recorder Engine
// Uses direct Supabase Storage REST + XHR for zero-dependency 0-100% progress.
// ============================================================================

import { SUPABASE_CONFIG } from "./app-config.js";

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB

export function isSupabaseConfigured() {
  return (
    Boolean(SUPABASE_CONFIG.url) &&
    Boolean(SUPABASE_CONFIG.anonKey) &&
    !SUPABASE_CONFIG.url.includes("PASTE_YOUR_") &&
    !SUPABASE_CONFIG.anonKey.includes("PASTE_YOUR_")
  );
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(s / 60);
  const secs = String(s % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function detectMediaCategory(file) {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return null;
}

// Compress large camera photos via <canvas> before upload (preserves GIFs/SVGs)
export async function compressImageIfNeeded(file) {
  const mime = (file.type || "").toLowerCase();
  if (!mime.startsWith("image/") || mime === "image/gif" || mime === "image/svg+xml") {
    return file;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1920;
      let { width, height } = img;

      if (width <= maxDim && height <= maxDim && file.size < 1.2 * 1024 * 1024) {
        resolve(file);
        return;
      }

      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob && blob.size < file.size) {
            const cleanBase = (file.name || "photo").replace(/\.[^/.]+$/, "");
            resolve(new File([blob], `${cleanBase}.jpg`, { type: "image/jpeg" }));
          } else {
            resolve(file);
          }
        },
        "image/jpeg",
        0.85
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

/**
 * Upload media to Supabase Storage under rooms/{roomId}/{senderUid}/{timestamp}_{name}
 * Returns { promise, abort } so the user can cancel an active upload if desired.
 */
export function startMediaUpload(file, roomId, senderUid, onProgress) {
  let activeXhr = null;

  const promise = new Promise((resolve, reject) => {
    if (!isSupabaseConfigured()) {
      reject(
        new Error(
          "Supabase Storage is not configured yet. Paste your URL & Anon Key in firebase-config.js."
        )
      );
      return;
    }

    if (!file) {
      reject(new Error("No file selected."));
      return;
    }

    if (file.size > MAX_MEDIA_BYTES) {
      reject(new Error(`File is ${formatBytes(file.size)} — maximum allowed is 50 MB.`));
      return;
    }

    const mediaType = detectMediaCategory(file);
    if (!mediaType) {
      reject(new Error("Unsupported file type. Choose an image, video, or audio file."));
      return;
    }

    const baseUrl = SUPABASE_CONFIG.url.replace(/\/+$/, "");
    const bucket = SUPABASE_CONFIG.bucketName;
    const safeName = (file.name || `${mediaType}.bin`).replace(/[^a-zA-Z0-9._-]/g, "_");
    // Path matches firestore.rules: rooms/{roomId}/{request.auth.uid}/...
    const storagePath = `rooms/${roomId}/${senderUid}/${Date.now()}_${safeName}`;
    const endpoint = `${baseUrl}/storage/v1/object/${bucket}/${storagePath}`;

    const xhr = new XMLHttpRequest();
    activeXhr = xhr;
    xhr.open("POST", endpoint, true);

    const contentType = (file.type || "application/octet-stream").split(";")[0].trim();
    xhr.setRequestHeader("Authorization", `Bearer ${SUPABASE_CONFIG.anonKey}`);
    xhr.setRequestHeader("apikey", SUPABASE_CONFIG.anonKey);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.setRequestHeader("x-upsert", "true");

    if (xhr.upload && typeof onProgress === "function") {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
          onProgress(pct);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === "function") onProgress(100);
        const publicUrl = `${baseUrl}/storage/v1/object/public/${bucket}/${storagePath}`;
        resolve({
          mediaUrl: publicUrl,
          storagePath,
          mediaType,
          fileName: file.name || safeName,
          fileSize: file.size
        });
      } else {
        let detail = xhr.statusText || "Storage upload rejected";
        try {
          const parsed = JSON.parse(xhr.responseText);
          detail = parsed.message || parsed.error || detail;
        } catch {
          // Non-JSON response
        }
        reject(new Error(`Upload error (${xhr.status}): ${detail}`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error while uploading media."));
    xhr.onabort = () => reject(new Error("UPLOAD_ABORTED"));

    xhr.send(file);
  });

  return {
    promise,
    abort: () => {
      if (activeXhr) activeXhr.abort();
    }
  };
}

// Delete an uploaded file from Supabase Storage when a message is recalled for both
export async function deleteMediaFromStorage(storagePath) {
  if (!storagePath || !isSupabaseConfigured()) return false;
  const baseUrl = SUPABASE_CONFIG.url.replace(/\/+$/, "");
  const bucket = SUPABASE_CONFIG.bucketName;
  const endpoint = `${baseUrl}/storage/v1/object/${bucket}/${storagePath}`;

  try {
    const res = await fetch(endpoint, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${SUPABASE_CONFIG.anonKey}`,
        apikey: SUPABASE_CONFIG.anonKey
      }
    });
    return res.ok;
  } catch (err) {
    console.warn("Storage cleanup warning:", err);
    return false;
  }
}

// Upload & compress a user's profile avatar to Supabase Storage (avatars/{uid}/...)
export async function uploadProfileAvatar(file, uid) {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase Storage is not configured yet.");
  }
  if (!file || !file.type || !file.type.startsWith("image/")) {
    throw new Error("Please select an image file (PNG, JPG, WebP, etc.).");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("Profile image must be under 15 MB.");
  }

  const processed = await compressImageIfNeeded(file);
  const baseUrl = SUPABASE_CONFIG.url.replace(/\/+$/, "");
  const bucket = SUPABASE_CONFIG.bucketName;
  const ext = (processed.name && processed.name.split(".").pop()) || "jpg";
  const storagePath = `avatars/${uid}/avatar_${Date.now()}.${ext.replace(/[^a-zA-Z0-9]/g, "") || "jpg"}`;
  const endpoint = `${baseUrl}/storage/v1/object/${bucket}/${storagePath}`;

  const contentType = (processed.type || "image/jpeg").split(";")[0].trim();
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SUPABASE_CONFIG.anonKey}`,
      apikey: SUPABASE_CONFIG.anonKey,
      "Content-Type": contentType,
      "x-upsert": "true"
    },
    body: processed
  });

  if (!res.ok) {
    let detail = res.statusText || "Upload failed";
    try {
      const parsed = await res.json();
      detail = parsed.message || parsed.error || detail;
    } catch {
      // Ignore non-JSON error
    }
    throw new Error(`Avatar upload error (${res.status}): ${detail}`);
  }

  return {
    photoURL: `${baseUrl}/storage/v1/object/public/${bucket}/${storagePath}`,
    storagePath
  };
}

// ============================================================================
// VoiceRecorderController — MediaRecorder + Live Canvas Waveform Visualizer
// ============================================================================
export class VoiceRecorderController {
  constructor({ canvas, onTick, onStateChange }) {
    this.canvas = canvas;
    this.onTick = onTick;
    this.onStateChange = onStateChange;

    this.mediaRecorder = null;
    this.stream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.rafId = null;
    this.timerId = null;
    this.chunks = [];
    this.seconds = 0;
    this.paused = false;
  }

  pickMimeType() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) {
      return "";
    }
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/aac",
      "audio/ogg;codecs=opus"
    ];
    return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  }

  async start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Microphone access requires HTTPS or localhost.");
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    const mimeType = this.pickMimeType();
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);

    this.chunks = [];
    this.seconds = 0;
    this.paused = false;

    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      source.connect(this.analyser);
    } catch {
      this.analyser = null;
    }

    this.mediaRecorder.start(120);
    if (this.onTick) this.onTick(0);
    if (this.onStateChange) this.onStateChange({ recording: true, paused: false });

    this.timerId = setInterval(() => {
      if (!this.paused) {
        this.seconds += 1;
        if (this.onTick) this.onTick(this.seconds);
      }
    }, 1000);

    this.drawWaveform();
  }

  drawWaveform() {
    if (!this.canvas || !this.analyser) return;
    const ctx = this.canvas.getContext("2d");
    const freqData = new Uint8Array(this.analyser.frequencyBinCount);

    const renderFrame = () => {
      if (!this.mediaRecorder || this.mediaRecorder.state === "inactive") return;
      this.rafId = requestAnimationFrame(renderFrame);

      const width = (this.canvas.width = this.canvas.clientWidth || 200);
      const height = (this.canvas.height = 30);
      this.analyser.getByteFrequencyData(freqData);
      ctx.clearRect(0, 0, width, height);

      const barW = 3;
      const gap = 2;
      const count = Math.max(1, Math.floor(width / (barW + gap)));
      const step = Math.max(1, Math.floor(freqData.length / count));

      ctx.fillStyle = this.paused ? "#64748b" : "#10b981";
      for (let i = 0; i < count; i++) {
        const value = freqData[(i * step) % freqData.length] || 0;
        const barH = Math.max(4, (value / 255) * height);
        const x = i * (barW + gap);
        const y = (height - barH) / 2;
        ctx.fillRect(x, y, barW, barH);
      }
    };

    renderFrame();
  }

  togglePause() {
    if (!this.mediaRecorder || this.mediaRecorder.state === "inactive") return false;
    if (this.paused) {
      this.mediaRecorder.resume();
      this.paused = false;
    } else {
      this.mediaRecorder.pause();
      this.paused = true;
    }
    if (this.onStateChange) {
      this.onStateChange({ recording: true, paused: this.paused });
    }
    return this.paused;
  }

  cancel() {
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
      this.mediaRecorder.onstop = null;
      this.mediaRecorder.stop();
    }
    this.cleanup();
  }

  finish() {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === "inactive") {
        this.cleanup();
        reject(new Error("No active voice recording."));
        return;
      }

      const finalDuration = Math.max(1, this.seconds);
      const rawMime = this.mediaRecorder.mimeType || "audio/webm";
      const cleanMime = rawMime.split(";")[0].trim() || "audio/webm";

      this.mediaRecorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: cleanMime });
        const ext =
          cleanMime.includes("mp4") || cleanMime.includes("aac")
            ? "m4a"
            : cleanMime.includes("ogg")
            ? "ogg"
            : "webm";
        const file = new File([blob], `voice_${Date.now()}.${ext}`, {
          type: cleanMime
        });
        this.cleanup();
        resolve({ file, durationSec: finalDuration });
      };

      try {
        this.mediaRecorder.requestData();
      } catch {
        // Ignore if browser doesn't need explicit flush
      }
      this.mediaRecorder.stop();
    });
  }

  cleanup() {
    clearInterval(this.timerId);
    this.timerId = null;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx && this.audioCtx.state !== "closed") {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.seconds = 0;
    this.paused = false;
    if (this.onStateChange) {
      this.onStateChange({ recording: false, paused: false });
    }
  }
}
