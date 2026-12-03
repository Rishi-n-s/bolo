// ============================================================================
// watch-together.js — Bolo Stage 5 Watch Together Engine
// Modes: 1) Firestore-Synced YouTube (Play/Pause/Seek/Speed + Loopback Guard)
//        2) WebRTC Screen Share with Mixed System Audio + Live Reactions
//        3) Firestore-Synced Local Video File (MP4/WebM)
// Security: Zero innerHTML — all DOM elements & labels built via textContent.
// ============================================================================

import {
  doc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import { formatDuration } from "./media-storage.js";

function extractYouTubeId(rawInput) {
  const str = (rawInput || "").trim();
  if (!str) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) {
    return str;
  }

  try {
    const u = new URL(str);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.split("/").filter(Boolean)[0];
      return id && id.length === 11 ? id : null;
    }
    if (u.searchParams.get("v")) {
      const v = u.searchParams.get("v");
      return v && v.length === 11 ? v : null;
    }
    const segments = u.pathname.split("/").filter(Boolean);
    const markerIdx = segments.findIndex((s) =>
      ["shorts", "embed", "live"].includes(s)
    );
    if (markerIdx !== -1 && segments[markerIdx + 1]) {
      return segments[markerIdx + 1].slice(0, 11);
    }
  } catch {
    // Fallback regex
  }

  const m = str.match(/(?:v=|\/)([a-zA-Z0-9_-]{11})(?:[?&/]|$)/);
  return m ? m[1] : null;
}

export class WatchTogetherController {
  constructor({ db, callManager, getCurrentUser, getActiveContext, showToast }) {
    this.db = db;
    this.callManager = callManager;
    this.getCurrentUser = getCurrentUser;
    this.getActiveContext = getActiveContext; // () => ({ roomId, partner })
    this.showToast = showToast;

    this.roomId = null;
    this.callId = null;
    this.unsubSync = null;

    this.theaterOpen = false;
    this.mode = "youtube"; // "youtube" | "screenshare" | "local"
    this.isLocalSharer = false;
    this.pendingSession = null; // Queued when launched from chat topbar before call connects

    // YouTube Player State & Loopback Guard
    this.ytReadyPromise = null;
    this.ytPlayer = null;
    this.currentVideoId = null;
    this.isApplyingRemote = false;
    this.lastRemoteActionMs = 0;

    // Local Video Blob URL
    this.localBlobUrl = null;
    this.selectedLocalFile = null;

    this.bindDom();
    this.bindEvents();
    this.hookIntoCallManager();
  }

  bindDom() {
    this.headerWatchBtn = document.getElementById("header-watch-btn");
    this.callWatchBtn = document.getElementById("call-watch-btn");
    this.callScreenShareBtn = document.getElementById("call-screenshare-btn");

    // Modal
    this.modal = document.getElementById("watch-modal");
    this.closeModalBtn = document.getElementById("close-watch-modal-btn");
    this.wtTabs = document.getElementById("wt-tabs");

    this.panelYt = document.getElementById("wt-panel-yt");
    this.panelScreen = document.getElementById("wt-panel-screen");
    this.panelLocal = document.getElementById("wt-panel-local");

    this.ytUrlInput = document.getElementById("wt-yt-input");
    this.startYtBtn = document.getElementById("wt-start-yt-btn");
    this.startScreenBtn = document.getElementById("wt-start-screen-btn");

    this.localFileInput = document.getElementById("wt-local-input");
    this.localPickBtn = document.getElementById("wt-local-pick-btn");
    this.localFileNameEl = document.getElementById("wt-local-filename");
    this.startLocalBtn = document.getElementById("wt-start-local-btn");

    // In-Call Theater Stage
    this.callOverlay = document.getElementById("call-overlay");
    this.callMediaStage = document.getElementById("call-media-stage");
    this.callTiltBanner = document.getElementById("call-tilt-banner");
    this.rotateLandscapeOverlay = document.getElementById("rotate-landscape-overlay");
    this.rotateLockBtn = document.getElementById("rotate-lock-btn");
    this.rotateExitWtBtn = document.getElementById("rotate-exit-wt-btn");

    this.theaterStage = document.getElementById("watch-theater-stage");
    this.theaterTitle = document.getElementById("wt-stage-title");
    this.theaterSyncBadge = document.getElementById("wt-sync-status");
    this.exitTheaterBtn = document.getElementById("wt-exit-btn");

    this.ytWrap = document.getElementById("wt-yt-wrap");
    this.screenWrap = document.getElementById("wt-screen-wrap");
    this.screenVideo = document.getElementById("wt-screen-video");
    this.screenAudioBadge = document.getElementById("wt-screen-audio-badge");

    this.localWrap = document.getElementById("wt-local-wrap");
    this.localVideoEl = document.getElementById("wt-local-video");
    this.localControlsBar = document.getElementById("wt-local-controls");
    this.localPlayBtn = document.getElementById("wt-local-play-btn");
    this.localTimeEl = document.getElementById("wt-local-time");
    this.localScrubber = document.getElementById("wt-local-scrubber");
    this.localSpeedSelect = document.getElementById("wt-local-speed");
  }

  bindEvents() {
    this.headerWatchBtn.addEventListener("click", () => this.openModal("youtube"));
    this.callWatchBtn.addEventListener("click", () => this.openModal("youtube"));
    this.callScreenShareBtn.addEventListener("click", () => this.handleDirectScreenShare());

    this.closeModalBtn.addEventListener("click", () => this.closeModal());
    this.modal.addEventListener("click", (e) => {
      if (e.target === this.modal) this.closeModal();
    });

    this.wtTabs.addEventListener("change", (e) => {
      const val = e.detail && e.detail.value;
      if (val) this.switchTab(val);
    });

    document.querySelectorAll(".wt-preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        this.ytUrlInput.value = chip.dataset.yt || "";
      });
    });

    this.startYtBtn.addEventListener("click", () => this.launchYouTubeSession());
    this.startScreenBtn.addEventListener("click", () => {
      this.closeModal();
      this.handleDirectScreenShare();
    });

    this.localPickBtn.addEventListener("click", () => this.localFileInput.click());
    this.localFileInput.addEventListener("change", () => {
      const f = this.localFileInput.files && this.localFileInput.files[0];
      if (!f) return;
      this.selectedLocalFile = f;
      this.localFileNameEl.textContent = f.name;
    });
    this.startLocalBtn.addEventListener("click", () => this.launchLocalVideoSession());

    this.exitTheaterBtn.addEventListener("click", () => this.exitTheater(true));

    if (this.callTiltBanner) {
      this.callTiltBanner.addEventListener("click", () => this.tryLockLandscape());
    }
    if (this.rotateLockBtn) {
      this.rotateLockBtn.addEventListener("click", () => this.tryLockLandscape());
    }
    if (this.rotateExitWtBtn) {
      this.rotateExitWtBtn.addEventListener("click", () => this.exitTheater(true));
    }

    window.addEventListener("resize", () => this.updateOrientationUI());
    window.addEventListener("orientationchange", () => this.updateOrientationUI());
    if (this.callOverlay && typeof MutationObserver !== "undefined") {
      new MutationObserver(() => this.updateOrientationUI()).observe(this.callOverlay, {
        attributes: true,
        attributeFilter: ["class"]
      });
    }

    // Local HTML5 Video Sync Controls
    this.localPlayBtn.addEventListener("click", () => {
      if (this.localVideoEl.paused) {
        this.localVideoEl.play().catch(() => {});
        this.publishState({
          state: "playing",
          currentTime: this.localVideoEl.currentTime,
          playbackRate: this.localVideoEl.playbackRate
        });
      } else {
        this.localVideoEl.pause();
        this.publishState({
          state: "paused",
          currentTime: this.localVideoEl.currentTime,
          playbackRate: this.localVideoEl.playbackRate
        });
      }
    });

    this.localVideoEl.addEventListener("play", () => {
      this.localPlayBtn.textContent = "Pause";
    });
    this.localVideoEl.addEventListener("pause", () => {
      this.localPlayBtn.textContent = "Play";
    });

    this.localVideoEl.addEventListener("timeupdate", () => {
      const dur = this.localVideoEl.duration || 0;
      const cur = this.localVideoEl.currentTime || 0;
      this.localTimeEl.textContent = `${formatDuration(cur)} / ${formatDuration(dur)}`;
      if (dur > 0) {
        this.localScrubber.value = String((cur / dur) * 100);
      }
    });

    this.localScrubber.addEventListener("change", () => {
      const dur = this.localVideoEl.duration || 0;
      if (!dur) return;
      const nextTime = (Number(this.localScrubber.value) / 100) * dur;
      this.localVideoEl.currentTime = nextTime;
      this.publishState({
        state: this.localVideoEl.paused ? "paused" : "playing",
        currentTime: nextTime,
        playbackRate: this.localVideoEl.playbackRate
      });
    });

    this.localSpeedSelect.addEventListener("change", () => {
      const spd = Number(this.localSpeedSelect.value || "1");
      this.localVideoEl.playbackRate = spd;
      this.publishState({
        state: this.localVideoEl.paused ? "paused" : "playing",
        currentTime: this.localVideoEl.currentTime,
        playbackRate: spd
      });
    });
  }

  hookIntoCallManager() {
    this.callManager.onCallConnectedHook = ({ roomId, callId }) => {
      this.roomId = roomId;
      this.callId = callId;
      this.subscribeToSyncDoc(roomId, callId);

      if (this.pendingSession) {
        const queued = this.pendingSession;
        this.pendingSession = null;
        setTimeout(() => {
          if (queued.mode === "youtube") {
            this.openTheaterUI("youtube", "YouTube Sync");
            this.loadOrCreateYouTube(queued.videoId, true);
            this.publishState({
              active: true,
              mode: "youtube",
              videoId: queued.videoId,
              title: "YouTube Watch Together",
              state: "playing",
              currentTime: 0,
              playbackRate: 1
            });
          } else if (queued.mode === "local") {
            this.startLocalPlayback(queued.file);
          }
        }, 650);
      }
    };

    this.callManager.onCallEndedHook = () => {
      if (this.unsubSync) {
        this.unsubSync();
        this.unsubSync = null;
      }
      this.exitTheater(false);
      this.roomId = null;
      this.callId = null;
      this.pendingSession = null;
    };
  }

  // ==========================================================================
  // 1. MODAL & SESSION LAUNCHERS
  // ==========================================================================
  openModal(defaultTab = "youtube") {
    this.switchTab(defaultTab);
    this.modal.classList.remove("hidden");
    if (defaultTab === "youtube") this.ytUrlInput.focus();
  }

  closeModal() {
    this.modal.classList.add("hidden");
  }

  switchTab(tab) {
    const map = [
      { key: "youtube", idx: 0, panel: this.panelYt },
      { key: "screenshare", idx: 1, panel: this.panelScreen },
      { key: "local", idx: 2, panel: this.panelLocal }
    ];
    map.forEach(({ key, idx, panel }) => {
      const active = key === tab;
      panel.classList.toggle("hidden", !active);
      if (active && this.wtTabs && "selected" in this.wtTabs) {
        this.wtTabs.selected = idx;
      }
    });
  }

  async ensureActiveCall() {
    if (this.callManager.state === "connected" && this.callId) {
      return true;
    }
    const { roomId, partner } = this.getActiveContext();
    if (!roomId || !partner) {
      this.showToast("Open a friend chat first.", "error");
      return false;
    }
    this.showToast("Calling friend — Watch Together will start as soon as they answer!");
    await this.callManager.startCall(roomId, partner, "video");
    return false;
  }

  async launchYouTubeSession() {
    const videoId = extractYouTubeId(this.ytUrlInput.value);
    if (!videoId) {
      this.showToast("Paste a valid YouTube link or 11-character Video ID.", "error");
      return;
    }

    this.closeModal();
    const alreadyInCall = await this.ensureActiveCall();
    if (!alreadyInCall) {
      this.pendingSession = { mode: "youtube", videoId };
      return;
    }

    this.openTheaterUI("youtube", "YouTube Watch Together");
    await this.loadOrCreateYouTube(videoId, true);
    await this.publishState({
      active: true,
      mode: "youtube",
      videoId,
      title: "YouTube Watch Together",
      state: "playing",
      currentTime: 0,
      playbackRate: 1
    });
  }

  async handleDirectScreenShare() {
    if (this.callManager.state !== "connected") {
      this.showToast("Start and connect a call first, then tap Share Screen.", "info");
      const { roomId, partner } = this.getActiveContext();
      if (roomId && partner && this.callManager.state === "idle") {
        await this.callManager.startCall(roomId, partner, "video");
      }
      return;
    }

    if (this.callManager.isSharingScreen) {
      await this.callManager.stopScreenShare();
      this.exitTheater(true);
      return;
    }

    try {
      const { stream, hasSystemAudio } = await this.callManager.startScreenShare(() => {
        this.isLocalSharer = false;
        this.exitTheater(true);
      });

      this.isLocalSharer = true;
      this.openTheaterUI("screenshare", "Sharing Your Screen");
      this.screenVideo.srcObject = stream;
      this.screenVideo.muted = true; // Avoid local echo on sharer's own PC
      this.screenVideo.play().catch(() => {});

      this.screenAudioBadge.textContent = hasSystemAudio
        ? "System Audio + Mic Live"
        : "Screen Video Only (Mic Active)";

      await this.publishState({
        active: true,
        mode: "screenshare",
        title: "Friend's Shared Screen",
        hasSystemAudio,
        state: "playing"
      });
    } catch (err) {
      if (err.name !== "NotAllowedError") {
        this.showToast(err.message || "Could not start screen share.", "error");
      }
    }
  }

  async launchLocalVideoSession() {
    if (!this.selectedLocalFile) {
      this.showToast("Choose an MP4 or WebM video file first.", "error");
      return;
    }
    const file = this.selectedLocalFile;
    this.closeModal();

    const alreadyInCall = await this.ensureActiveCall();
    if (!alreadyInCall) {
      this.pendingSession = { mode: "local", file };
      return;
    }

    await this.startLocalPlayback(file);
  }

  async startLocalPlayback(file) {
    if (this.localBlobUrl) URL.revokeObjectURL(this.localBlobUrl);
    this.localBlobUrl = URL.createObjectURL(file);

    this.openTheaterUI("local", file.name);
    this.localVideoEl.src = this.localBlobUrl;
    this.localVideoEl.play().catch(() => {});

    await this.publishState({
      active: true,
      mode: "local",
      title: file.name,
      state: "playing",
      currentTime: 0,
      playbackRate: 1
    });
  }

  // ==========================================================================
  // 2. FIRESTORE REAL-TIME WATCH-TOGETHER STATE SYNC
  // ==========================================================================
  subscribeToSyncDoc(roomId, callId) {
    if (this.unsubSync) this.unsubSync();
    const stateRef = doc(this.db, "rooms", roomId, "calls", callId, "watchTogether", "state");

    this.unsubSync = onSnapshot(stateRef, (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const me = this.getCurrentUser();
      this.theaterSyncBadge.textContent = snap.metadata.fromCache ? "Syncing…" : "Synced";

      if (me && data.updatedBy === me.uid) return;

      if (!data.active) {
        if (this.theaterOpen) {
          this.showToast("Friend closed Watch Together.");
          this.exitTheater(false);
        }
        return;
      }

      this.applyRemoteState(data);
    });
  }

  async publishState(fields) {
    const me = this.getCurrentUser();
    if (!this.roomId || !this.callId || !me || this.isApplyingRemote) return;

    const stateRef = doc(
      this.db,
      "rooms",
      this.roomId,
      "calls",
      this.callId,
      "watchTogether",
      "state"
    );

    try {
      await setDoc(
        stateRef,
        {
          active: this.theaterOpen,
          mode: this.mode,
          ...fields,
          updatedBy: me.uid,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    } catch (err) {
      console.warn("WatchTogether sync publish warning:", err);
    }
  }

  async applyRemoteState(data) {
    this.isApplyingRemote = true;
    this.lastRemoteActionMs = Date.now();

    if (!this.theaterOpen || this.mode !== data.mode) {
      this.openTheaterUI(data.mode, data.title || "Watching Together");
    }

    if (data.mode === "youtube" && data.videoId) {
      await this.syncRemoteYouTube(data);
    } else if (data.mode === "screenshare") {
      // Viewer attaches incoming WebRTC remote stream into Theater screen video
      if (this.callManager.remoteStream) {
        this.screenVideo.srcObject = this.callManager.remoteStream;
        this.screenVideo.muted = false;
        this.screenVideo.play().catch(() => {});
      }
      this.screenAudioBadge.textContent = data.hasSystemAudio
        ? "System Audio Live"
        : "Screen Shared";
    } else if (data.mode === "local") {
      if (!this.localVideoEl.src) {
        this.showToast("Friend started a local video — select the matching file via Watch Together -> Local Video, or ask them to use Screen Share!");
      } else {
        if (
          typeof data.currentTime === "number" &&
          Math.abs(this.localVideoEl.currentTime - data.currentTime) > 1.8
        ) {
          this.localVideoEl.currentTime = data.currentTime;
        }
        if (typeof data.playbackRate === "number") {
          this.localVideoEl.playbackRate = data.playbackRate;
          this.localSpeedSelect.value = String(data.playbackRate);
        }
        if (data.state === "playing" && this.localVideoEl.paused) {
          this.localVideoEl.play().catch(() => {});
        } else if (data.state === "paused" && !this.localVideoEl.paused) {
          this.localVideoEl.pause();
        }
      }
    }

    setTimeout(() => {
      this.isApplyingRemote = false;
    }, 1100);
  }

  // ==========================================================================
  // 3. YOUTUBE IFRAME API LOADER & PLAYER SYNC
  // ==========================================================================
  ensureYouTubeApi() {
    if (window.YT && window.YT.Player) {
      return Promise.resolve();
    }
    if (this.ytReadyPromise) return this.ytReadyPromise;

    this.ytReadyPromise = new Promise((resolve) => {
      if (!document.getElementById("bolo-yt-api")) {
        const script = document.createElement("script");
        script.id = "bolo-yt-api";
        script.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(script);
      }

      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prev === "function") prev();
        resolve();
      };

      const poll = setInterval(() => {
        if (window.YT && window.YT.Player) {
          clearInterval(poll);
          resolve();
        }
      }, 200);
    });

    return this.ytReadyPromise;
  }

  async loadOrCreateYouTube(videoId, autoPlay) {
    await this.ensureYouTubeApi();
    this.currentVideoId = videoId;

    if (this.ytPlayer && typeof this.ytPlayer.loadVideoById === "function") {
      this.ytPlayer.loadVideoById({ videoId, startSeconds: 0 });
      if (!autoPlay && this.ytPlayer.pauseVideo) {
        this.ytPlayer.pauseVideo();
      }
      return;
    }

    this.ytWrap.replaceChildren();
    const mountDiv = document.createElement("div");
    mountDiv.id = "bolo-yt-player";
    this.ytWrap.appendChild(mountDiv);

    this.ytPlayer = new window.YT.Player("bolo-yt-player", {
      videoId,
      width: "100%",
      height: "100%",
      playerVars: {
        autoplay: autoPlay ? 1 : 0,
        controls: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1
      },
      events: {
        onReady: (ev) => {
          if (autoPlay) ev.target.playVideo();
        },
        onStateChange: (ev) => this.handleYouTubeStateChange(ev)
      }
    });
  }

  handleYouTubeStateChange(ev) {
    if (!this.theaterOpen || this.isApplyingRemote) return;
    if (Date.now() - this.lastRemoteActionMs < 1400) return;
    if (!this.ytPlayer || !window.YT) return;

    const st = ev.data;
    const cur = this.ytPlayer.getCurrentTime ? this.ytPlayer.getCurrentTime() : 0;
    const rate = this.ytPlayer.getPlaybackRate ? this.ytPlayer.getPlaybackRate() : 1;

    if (st === window.YT.PlayerState.PLAYING) {
      this.publishState({
        state: "playing",
        videoId: this.currentVideoId,
        currentTime: cur,
        playbackRate: rate
      });
    } else if (st === window.YT.PlayerState.PAUSED) {
      this.publishState({
        state: "paused",
        videoId: this.currentVideoId,
        currentTime: cur,
        playbackRate: rate
      });
    }
  }

  async syncRemoteYouTube(data) {
    if (!this.ytPlayer || !this.ytPlayer.getPlayerState || this.currentVideoId !== data.videoId) {
      await this.loadOrCreateYouTube(data.videoId, data.state === "playing");
      return;
    }

    const localCur = this.ytPlayer.getCurrentTime ? this.ytPlayer.getCurrentTime() : 0;
    if (typeof data.currentTime === "number" && Math.abs(localCur - data.currentTime) > 2.0) {
      this.ytPlayer.seekTo(data.currentTime, true);
    }

    if (typeof data.playbackRate === "number" && this.ytPlayer.setPlaybackRate) {
      this.ytPlayer.setPlaybackRate(data.playbackRate);
    }

    const pState = this.ytPlayer.getPlayerState();
    if (
      data.state === "playing" &&
      pState !== window.YT.PlayerState.PLAYING &&
      pState !== window.YT.PlayerState.BUFFERING
    ) {
      this.ytPlayer.playVideo();
    } else if (data.state === "paused" && pState !== window.YT.PlayerState.PAUSED) {
      this.ytPlayer.pauseVideo();
    }
  }

  // ==========================================================================
  // 4. THEATER STAGE LIFECYCLE & LANDSCAPE ORIENTATION
  // ==========================================================================
  async tryLockLandscape() {
    try {
      if (this.callOverlay && !document.fullscreenElement && this.callOverlay.requestFullscreen) {
        await this.callOverlay.requestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked outside user gesture
    }
    try {
      if (screen.orientation && typeof screen.orientation.lock === "function") {
        await screen.orientation.lock("landscape");
      }
    } catch {
      // Orientation lock not supported on all browsers (e.g., iOS Safari)
    }
    this.updateOrientationUI();
  }

  updateOrientationUI() {
    if (!this.callOverlay) return;
    const callVisible = !this.callOverlay.classList.contains("hidden");
    const isPortrait = window.innerHeight > window.innerWidth;
    const isCompactViewport = Math.min(window.innerWidth, window.innerHeight) < 900;

    if (!callVisible) {
      if (this.callTiltBanner) this.callTiltBanner.classList.add("hidden");
      if (this.rotateLandscapeOverlay) this.rotateLandscapeOverlay.classList.add("hidden");
      return;
    }

    if (this.theaterOpen && isPortrait) {
      if (this.rotateLandscapeOverlay) this.rotateLandscapeOverlay.classList.remove("hidden");
      if (this.callTiltBanner) this.callTiltBanner.classList.add("hidden");
    } else {
      if (this.rotateLandscapeOverlay) this.rotateLandscapeOverlay.classList.add("hidden");
      if (this.callTiltBanner) {
        this.callTiltBanner.classList.toggle("hidden", !(isPortrait && isCompactViewport && !this.theaterOpen));
      }
    }
  }

  openTheaterUI(mode, title) {
    this.theaterOpen = true;
    this.mode = mode;
    this.theaterTitle.textContent = title || "Watching Together";

    this.ytWrap.classList.toggle("hidden", mode !== "youtube");
    this.screenWrap.classList.toggle("hidden", mode !== "screenshare");
    this.localWrap.classList.toggle("hidden", mode !== "local");
    this.localControlsBar.classList.toggle("hidden", mode !== "local");

    if (this.callMediaStage) this.callMediaStage.classList.add("wt-active");
    this.theaterStage.classList.remove("hidden");
    this.tryLockLandscape();
    this.updateOrientationUI();
  }

  async exitTheater(notifyPartner) {
    const wasOpen = this.theaterOpen;
    this.theaterOpen = false;
    this.theaterStage.classList.add("hidden");
    if (this.callMediaStage) this.callMediaStage.classList.remove("wt-active");
    try {
      if (screen.orientation && typeof screen.orientation.unlock === "function") {
        screen.orientation.unlock();
      }
    } catch {
      // Ignore
    }
    this.updateOrientationUI();

    if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === "function") {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // Ignore
      }
    }

    if (this.isLocalSharer) {
      this.isLocalSharer = false;
      await this.callManager.stopScreenShare();
    }

    this.screenVideo.srcObject = null;
    this.localVideoEl.pause();

    if (notifyPartner && wasOpen) {
      await this.publishState({ active: false, state: "stopped" });
    }
  }
}
