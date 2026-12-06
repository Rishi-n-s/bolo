// ============================================================================
// calls-webrtc.js — Tether Stage 4 WebRTC 1-to-1 Audio & Video Calling Engine
// Features: Firestore Signaling, ICE Candidate Buffering, STUN + TURN Config,
//           Incoming & Outgoing Screens, Auto ICE-Restart Reconnecting State,
//           Mic Mute, Camera On/Off, Front/Back Camera Flip, Draggable PIP,
//           Fit/Fill + Fullscreen, and Live RTCPeerConnection Stats Panel.
// Security: Zero innerHTML — all labels & stats rendered via textContent.
// ============================================================================

import {
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import { ICE_SERVERS } from "./app-config.js";
import { formatDuration } from "./media-storage.js";
import { VideoCVProcessor } from "./cv-effects.js";

function buildRtcConfiguration() {
  const servers = Array.isArray(ICE_SERVERS) ? [...ICE_SERVERS] : [
    { urls: "stun:stun.l.google.com:19302" }
  ];

  // Optional runtime TURN override via localStorage for quick mobile network testing
  const customTurnUrl = localStorage.getItem("tether_turn_url");
  if (customTurnUrl) {
    const turnEntry = { urls: customTurnUrl };
    const u = localStorage.getItem("tether_turn_username");
    const c = localStorage.getItem("tether_turn_credential");
    if (u) turnEntry.username = u;
    if (c) turnEntry.credential = c;
    servers.push(turnEntry);
  }

  return {
    iceServers: servers,
    iceCandidatePoolSize: 8
  };
}

export class WebRTCCallManager {
  constructor({ db, getCurrentUser, getMyProfile, onOpenRoom, showToast }) {
    this.db = db;
    this.getCurrentUser = getCurrentUser;
    this.getMyProfile = getMyProfile;
    this.onOpenRoom = onOpenRoom;
    this.showToast = showToast;

    // Signaling & PeerConnection State
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.callRoomId = null;
    this.callId = null;
    this.isCaller = false;
    this.callType = "video"; // "audio" | "video"
    this.state = "idle"; // "idle" | "calling" | "ringing" | "connecting" | "connected" | "reconnecting"

    this.micMuted = false;
    this.camOff = false;
    this.facingMode = "user";
    this.mirrored = true;
    this.fitContain = true;
    this.pipSize = "md"; // "sm" | "md" | "lg"

    this.remoteCandidateQueue = [];
    this.seenCandidateKeys = new Set();

    // Watchers & Timers
    this.roomCallWatchers = new Map(); // roomId -> unsubscribe fn
    this.unsubCallDoc = null;
    this.unsubRemoteCandidates = null;
    this.pendingIncoming = null; // { roomId, callId, data }

    this.ringTimeout = null;
    this.reconnectTimeout = null;
    this.durationTimer = null;
    this.durationSec = 0;
    this.statsTimer = null;

    // Synthesized Ringtone AudioContext
    this.toneCtx = null;
    this.toneInterval = null;

    // Stage 5 Screen Share & Audio Mixing State
    this.screenStream = null;
    this.mixAudioCtx = null;
    this.isSharingScreen = false;
    this.onCallConnectedHook = null;
    this.onCallEndedHook = null;

    this.bindDom();
    this.bindEvents();
    this.setupDraggablePip();
  }

  bindDom() {
    this.startAudioBtn = document.getElementById("start-audio-call-btn");
    this.startVideoBtn = document.getElementById("start-video-call-btn");

    // Incoming Call Modal
    this.incomingModal = document.getElementById("incoming-call-modal");
    this.incomingAvatar = document.getElementById("incoming-caller-avatar");
    this.incomingName = document.getElementById("incoming-caller-name");
    this.incomingKind = document.getElementById("incoming-call-kind");
    this.acceptCallBtn = document.getElementById("accept-call-btn");
    this.declineCallBtn = document.getElementById("decline-call-btn");

    // Fullscreen Call Overlay
    this.callOverlay = document.getElementById("call-overlay");
    this.outgoingStage = document.getElementById("outgoing-call-stage");
    this.outgoingBadge = document.getElementById("outgoing-call-badge");
    this.outgoingAvatar = document.getElementById("outgoing-partner-avatar");
    this.outgoingName = document.getElementById("outgoing-partner-name");
    this.outgoingStatus = document.getElementById("outgoing-call-status");
    this.outgoingCancelBtn = document.getElementById("outgoing-cancel-btn");

    // Connected Media Stage
    this.remoteVideo = document.getElementById("remote-video");
    this.remoteAudio = document.getElementById("remote-audio");
    this.remotePlaceholder = document.getElementById("remote-placeholder-stage");
    this.remotePlaceholderAvatar = document.getElementById("remote-placeholder-avatar");
    this.remotePlaceholderName = document.getElementById("remote-placeholder-name");
    this.remotePlaceholderSub = document.getElementById("remote-placeholder-sub");

    this.reconnectBanner = document.getElementById("call-reconnect-banner");

    // Local Draggable PIP
    this.localPip = document.getElementById("local-pip");
    this.localVideo = document.getElementById("local-video");
    this.localCamOffBox = document.getElementById("local-cam-off");
    this.pipResizeBtn = document.getElementById("pip-resize-btn");

    // Top Bar & Stats Panel
    this.callPartnerName = document.getElementById("call-partner-name");
    this.callTimerEl = document.getElementById("call-timer");
    this.callQualityBadge = document.getElementById("call-quality-badge");
    this.callFitBtn = document.getElementById("call-fit-btn");
    this.callFullscreenBtn = document.getElementById("call-fullscreen-btn");
    this.callStatsToggleBtn = document.getElementById("call-stats-toggle-btn");

    this.statsPanel = document.getElementById("call-stats-panel");
    this.closeStatsBtn = document.getElementById("close-stats-btn");
    this.statConn = document.getElementById("stat-conn");
    this.statIce = document.getElementById("stat-ice");
    this.statRtt = document.getElementById("stat-rtt");
    this.statLoss = document.getElementById("stat-loss");
    this.statRes = document.getElementById("stat-res");
    this.statPair = document.getElementById("stat-pair");

    // Bottom Controls
    this.micBtn = document.getElementById("call-mic-btn");
    this.micLabel = document.getElementById("call-mic-label");
    this.camBtn = document.getElementById("call-cam-btn");
    this.camLabel = document.getElementById("call-cam-label");
    this.flipBtn = document.getElementById("call-flip-btn");
    this.mirrorBtn = document.getElementById("call-mirror-btn");
    this.hangupBtn = document.getElementById("call-hangup-btn");

    // Computer Vision Studio Controls
    this.cvBtn = document.getElementById("call-cv-btn");
    this.cvPanel = document.getElementById("call-cv-panel");
    this.closeCvBtn = document.getElementById("close-cv-btn");
    this.cvStatusLabel = document.getElementById("cv-status-label");
    this.cvBgButtons = Array.from(document.querySelectorAll("[data-cv-bg]"));
    this.cvGesturesBtn = document.getElementById("cv-gestures-btn");
    this.cvAutoFrameBtn = document.getElementById("cv-autoframe-btn");

    this.cv = new VideoCVProcessor({
      onStatus: (statusText) => {
        if (this.cvStatusLabel) this.cvStatusLabel.textContent = statusText;
      },
      onGestureDetected: (gesture) => {
        this.showToast(`Gesture VFX: ${gesture.label}`);
      }
    });
  }

  bindEvents() {
    this.acceptCallBtn.addEventListener("click", () => this.acceptIncomingCall());
    this.declineCallBtn.addEventListener("click", () => this.declineIncomingCall());
    this.outgoingCancelBtn.addEventListener("click", () => this.hangup(true));
    this.hangupBtn.addEventListener("click", () => this.hangup(true));

    this.micBtn.addEventListener("click", () => this.toggleMic());
    this.camBtn.addEventListener("click", () => this.toggleCamera());
    this.flipBtn.addEventListener("click", () => this.flipCamera());
    this.mirrorBtn.addEventListener("click", () => {
      this.mirrored = !this.mirrored;
      this.localVideo.classList.toggle("mirrored", this.mirrored);
    });

    this.callFitBtn.addEventListener("click", () => this.toggleFitMode());
    this.remoteVideo.addEventListener("dblclick", () => this.toggleFitMode());

    const cyclePipSize = (e) => {
      if (e) e.stopPropagation();
      const order = ["md", "lg", "sm"];
      this.pipSize = order[(order.indexOf(this.pipSize) + 1) % order.length];
      if (this.localPip) {
        this.localPip.classList.toggle("pip-sm", this.pipSize === "sm");
        this.localPip.classList.toggle("pip-lg", this.pipSize === "lg");
      }
    };
    if (this.pipResizeBtn) {
      this.pipResizeBtn.addEventListener("click", cyclePipSize);
    }
    if (this.localPip) {
      this.localPip.addEventListener("dblclick", cyclePipSize);
    }

    this.callFullscreenBtn.addEventListener("click", async () => {
      try {
        if (!document.fullscreenElement) {
          await this.callOverlay.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore if unsupported on iOS Safari standalone
      }
    });

    this.callStatsToggleBtn.addEventListener("click", () => {
      this.statsPanel.classList.toggle("hidden");
    });

    if (this.cvBtn && this.cvPanel) {
      this.cvBtn.addEventListener("click", () => {
        this.cvPanel.classList.toggle("hidden");
      });
    }
    if (this.closeCvBtn && this.cvPanel) {
      this.closeCvBtn.addEventListener("click", () => {
        this.cvPanel.classList.add("hidden");
      });
    }
    this.cvBgButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.cvBg || "none";
        this.cvBgButtons.forEach((b) => b.classList.toggle("active", b === btn));
        this.applyCVOptions({ bgMode: mode });
      });
    });
    if (this.cvGesturesBtn) {
      this.cvGesturesBtn.addEventListener("click", () => {
        const next = !this.cv.gesturesEnabled;
        this.cvGesturesBtn.classList.toggle("active", next);
        this.cvGesturesBtn.textContent = next ? "On" : "Off";
        this.applyCVOptions({ gesturesEnabled: next });
      });
    }
    if (this.cvAutoFrameBtn) {
      this.cvAutoFrameBtn.addEventListener("click", () => {
        const next = !this.cv.autoFrameEnabled;
        this.cvAutoFrameBtn.classList.toggle("active", next);
        this.cvAutoFrameBtn.textContent = next ? "On" : "Off";
        this.applyCVOptions({ autoFrameEnabled: next });
      });
    }
    this.closeStatsBtn.addEventListener("click", () => {
      this.statsPanel.classList.add("hidden");
    });

    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.shiftKey && (e.key === "S" || e.key === "s")) {
        if (this.state !== "idle") {
          e.preventDefault();
          this.statsPanel.classList.toggle("hidden");
        }
      }
    });

    window.addEventListener("online", () => {
      if (this.pc && (this.state === "reconnecting" || this.state === "connected")) {
        this.attemptIceRestart();
      }
    });

    window.addEventListener("offline", () => {
      if (this.state === "connected") {
        this.enterReconnectingState();
      }
    });

    window.addEventListener("beforeunload", () => {
      if (this.callId) this.hangup(true);
    });
  }

  // ==========================================================================
  // 1. WATCH INCOMING CALLS ACROSS ALL FRIEND ROOMS
  // ==========================================================================
  syncRoomWatchers(roomIds) {
    const nextSet = new Set(roomIds);

    this.roomCallWatchers.forEach((unsub, rId) => {
      if (!nextSet.has(rId)) {
        unsub();
        this.roomCallWatchers.delete(rId);
      }
    });

    nextSet.forEach((rId) => {
      if (this.roomCallWatchers.has(rId)) return;
      const callsCol = collection(this.db, "rooms", rId, "calls");
      const q = query(callsCol, where("status", "in", ["calling", "ringing"]));

      const unsub = onSnapshot(q, (snap) => {
        const me = this.getCurrentUser();
        if (!me) return;

        snap.docChanges().forEach((change) => {
          const data = change.doc.data();
          const cId = change.doc.id;
          if (data.callerUid === me.uid) return;

          // Ignore stale call docs older than 2 minutes (tolerates minor clock skew)
          const createdMs =
            data.createdAtMs ||
            (data.createdAt && typeof data.createdAt.toMillis === "function"
              ? data.createdAt.toMillis()
              : Date.now());
          const ageMs = Date.now() - createdMs;
          if (ageMs > 120000) return;

          if (change.type === "added") {
            this.handleIncomingCallSignal(rId, cId, data);
          } else if (change.type === "removed") {
            if (this.pendingIncoming && this.pendingIncoming.callId === cId) {
              this.dismissIncomingModal();
            }
          }
        });
      });

      this.roomCallWatchers.set(rId, unsub);
    });
  }

  clearAllWatchers() {
    this.roomCallWatchers.forEach((unsub) => unsub());
    this.roomCallWatchers.clear();
    this.hangup(false);
  }

  // ==========================================================================
  // 2. START OUTGOING CALL (AUDIO OR VIDEO)
  // ==========================================================================
  async startCall(roomId, partnerProfile, type = "video") {
    const me = this.getCurrentUser();
    const myProf = this.getMyProfile();
    if (!me || !myProf || !roomId || !partnerProfile) return;

    if (this.state !== "idle") {
      this.showToast("A call is already active.", "error");
      return;
    }

    this.callRoomId = roomId;
    this.callType = type;
    this.isCaller = true;
    this.micMuted = false;
    this.camOff = type === "audio";
    this.facingMode = "user";

    try {
      await this.acquireLocalMedia(type);
    } catch (err) {
      this.showToast(`Camera/microphone error: ${err.message}`, "error");
      this.releaseMedia();
      return;
    }

    this.state = "calling";
    this.prepareCallOverlayUI(partnerProfile, type, true);
    this.startSynthesizedTone("ringback");

    try {
      const callsCol = collection(this.db, "rooms", roomId, "calls");
      const callDocRef = doc(callsCol);
      this.callId = callDocRef.id;
      this.callDocCreated = false;
      this.localCandidateQueue = [];

      this.createPeerConnection(roomId);
      this.localStream.getTracks().forEach((track) => {
        this.pc.addTrack(track, this.localStream);
      });

      const offer = await this.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true
      });
      await this.pc.setLocalDescription(offer);

      await setDoc(callDocRef, {
        callerUid: me.uid,
        callerName: myProf.displayName,
        callerInitials: myProf.initials || "US",
        calleeUid: partnerProfile.uid || "",
        calleeName: partnerProfile.displayName || "Friend",
        callType: type,
        status: "calling",
        callerCamOff: this.camOff,
        calleeCamOff: type === "audio",
        offer: { type: offer.type, sdp: offer.sdp },
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });

      this.callDocCreated = true;
      await this.flushLocalCandidateQueue(roomId);
      this.bindSignalingStreams(roomId, callDocRef.id, partnerProfile);

      // 38-second unanswered timeout
      clearTimeout(this.ringTimeout);
      this.ringTimeout = setTimeout(async () => {
        if (this.state === "calling" || this.state === "ringing") {
          this.showToast("No answer.");
          try {
            await updateDoc(callDocRef, { status: "missed" });
          } catch {
            // Ignore
          }
          this.hangup(false);
        }
      }, 38000);
    } catch (err) {
      console.error("Start call error:", err);
      this.showToast("Failed to initiate call.", "error");
      this.hangup(false);
    }
  }

  // ==========================================================================
  // 3. INCOMING CALL HANDLING (RING, ACCEPT, DECLINE)
  // ==========================================================================
  async handleIncomingCallSignal(roomId, callId, data) {
    if (this.state !== "idle" || this.pendingIncoming) {
      // Auto-signal busy if already on another call
      try {
        await updateDoc(doc(this.db, "rooms", roomId, "calls", callId), {
          status: "busy"
        });
      } catch {
        // Ignore
      }
      return;
    }

    this.pendingIncoming = { roomId, callId, data };
    this.incomingAvatar.textContent = data.callerInitials || "FR";
    this.incomingName.textContent = data.callerName || "Friend";
    this.incomingKind.textContent =
      data.callType === "video" ? "Incoming Video Call…" : "Incoming Audio Call…";
    this.incomingModal.classList.remove("hidden");
    this.startSynthesizedTone("ringtone");

    // Let caller know device is actively ringing
    if (data.status === "calling") {
      updateDoc(doc(this.db, "rooms", roomId, "calls", callId), {
        status: "ringing"
      }).catch(() => {});
    }

    // Watch call doc while ringing in case caller cancels
    const tempUnsub = onSnapshot(
      doc(this.db, "rooms", roomId, "calls", callId),
      (snap) => {
        if (!snap.exists()) {
          tempUnsub();
          if (this.pendingIncoming && this.pendingIncoming.callId === callId) {
            this.dismissIncomingModal();
          }
          return;
        }
        const st = snap.data().status;
        if (st === "ended" || st === "missed" || st === "declined") {
          tempUnsub();
          if (this.pendingIncoming && this.pendingIncoming.callId === callId) {
            this.dismissIncomingModal();
            this.showToast("Missed call.");
          }
        }
      }
    );
    this.pendingIncoming.tempUnsub = tempUnsub;
  }

  dismissIncomingModal() {
    if (this.pendingIncoming && this.pendingIncoming.tempUnsub) {
      this.pendingIncoming.tempUnsub();
    }
    this.pendingIncoming = null;
    this.incomingModal.classList.add("hidden");
    this.stopSynthesizedTone();
  }

  async declineIncomingCall() {
    if (!this.pendingIncoming) return;
    const { roomId, callId } = this.pendingIncoming;
    this.dismissIncomingModal();
    try {
      await updateDoc(doc(this.db, "rooms", roomId, "calls", callId), {
        status: "declined"
      });
    } catch {
      // Ignore
    }
  }

  async acceptIncomingCall() {
    if (!this.pendingIncoming) return;
    const { roomId, callId, data } = this.pendingIncoming;
    this.dismissIncomingModal();

    if (this.onOpenRoom) {
      await this.onOpenRoom(roomId);
    }

    this.callRoomId = roomId;
    this.callId = callId;
    this.isCaller = false;
    this.callType = data.callType || "video";
    this.micMuted = false;
    this.camOff = this.callType === "audio";
    this.facingMode = "user";

    const partnerProfile = {
      uid: data.callerUid,
      displayName: data.callerName || "Friend",
      initials: data.callerInitials || "FR"
    };

    try {
      await this.acquireLocalMedia(this.callType);
    } catch (err) {
      this.showToast(`Microphone/camera access needed: ${err.message}`, "error");
      await updateDoc(doc(this.db, "rooms", roomId, "calls", callId), {
        status: "declined"
      }).catch(() => {});
      this.releaseMedia();
      return;
    }

    this.state = "connecting";
    this.prepareCallOverlayUI(partnerProfile, this.callType, false);

    try {
      const callRef = doc(this.db, "rooms", roomId, "calls", callId);
      const freshSnap = await getDoc(callRef);
      if (!freshSnap.exists()) {
        this.hangup(false);
        return;
      }
      const freshData = freshSnap.data();

      this.callDocCreated = true;
      this.localCandidateQueue = [];
      this.createPeerConnection(roomId);
      this.localStream.getTracks().forEach((track) => {
        this.pc.addTrack(track, this.localStream);
      });

      this.bindSignalingStreams(roomId, callId, partnerProfile);

      await this.pc.setRemoteDescription(new RTCSessionDescription(freshData.offer));
      await this.flushCandidateQueue();

      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);

      await updateDoc(callRef, {
        answer: { type: answer.type, sdp: answer.sdp },
        status: "connected",
        calleeCamOff: this.camOff
      });

      this.updateRemoteVideoVisibility(Boolean(freshData.callerCamOff), partnerProfile);
    } catch (err) {
      console.error("Accept call error:", err);
      this.showToast("Could not connect call.", "error");
      this.hangup(true);
    }
  }

  // ==========================================================================
  // 4. PEER CONNECTION, ICE BUFFERING & RECONNECT RECOVERY
  // ==========================================================================
  createPeerConnection(roomId) {
    this.remoteCandidateQueue = [];
    this.seenCandidateKeys.clear();
    this.remoteStream = new MediaStream();
    this.remoteVideo.muted = true; // Audio plays via remoteAudio so video always autoplays cleanly
    this.remoteVideo.srcObject = this.remoteStream;
    this.remoteAudio.srcObject = this.remoteStream;

    this.pc = new RTCPeerConnection(buildRtcConfiguration());

    this.pc.ontrack = (event) => {
      const addUniqueTrack = (track) => {
        if (!track) return;
        if (!this.remoteStream.getTrackById(track.id)) {
          this.remoteStream.addTrack(track);
        }
        track.onunmute = () => {
          this.remoteVideo.play().catch(() => {});
          this.remoteAudio.play().catch(() => {});
          if (this.state === "connecting" || this.state === "calling" || this.state === "ringing") {
            this.enterConnectedState();
          }
        };
      };

      if (event.streams && event.streams[0]) {
        event.streams[0].getTracks().forEach(addUniqueTrack);
      } else if (event.track) {
        addUniqueTrack(event.track);
      }
      this.remoteVideo.play().catch(() => {});
      this.remoteAudio.play().catch(() => {});
    };

    this.pc.onicecandidate = async (event) => {
      const me = this.getCurrentUser();
      if (!event.candidate || !this.callId || !me) return;
      const candPayload = {
        uid: me.uid,
        candidate: event.candidate.candidate,
        sdpMid: event.candidate.sdpMid,
        sdpMLineIndex: event.candidate.sdpMLineIndex
      };
      if (!this.callDocCreated) {
        this.localCandidateQueue = this.localCandidateQueue || [];
        this.localCandidateQueue.push(candPayload);
        return;
      }
      const subcol = this.isCaller ? "callerCandidates" : "calleeCandidates";
      try {
        await addDoc(
          collection(this.db, "rooms", roomId, "calls", this.callId, subcol),
          candPayload
        );
      } catch {
        // Ignore if call ended concurrently
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      if (!this.pc) return;
      const ice = this.pc.iceConnectionState;
      this.statIce.textContent = ice;

      if (ice === "connected" || ice === "completed") {
        this.enterConnectedState();
      } else if (ice === "disconnected") {
        this.enterReconnectingState();
      } else if (ice === "failed") {
        this.enterReconnectingState();
        this.attemptIceRestart();
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (!this.pc) return;
      this.statConn.textContent = this.pc.connectionState;
      if (this.pc.connectionState === "connected") {
        this.enterConnectedState();
      }
    };
  }

  bindSignalingStreams(roomId, callId, partnerProfile) {
    const callRef = doc(this.db, "rooms", roomId, "calls", callId);

    this.unsubCallDoc = onSnapshot(callRef, async (snap) => {
      if (!snap.exists()) {
        this.hangup(false);
        return;
      }
      const data = snap.data();

      if (this.isCaller && data.status === "ringing" && this.state === "calling") {
        this.state = "ringing";
        this.outgoingStatus.textContent = "Ringing…";
      }

      if (
        this.isCaller &&
        (data.status === "connected" || data.answer) &&
        (this.state === "calling" || this.state === "ringing")
      ) {
        this.state = "connecting";
        clearTimeout(this.ringTimeout);
        this.stopSynthesizedTone();
        this.outgoingStage.classList.add("hidden");
        this.callTimerEl.textContent = "Connecting…";
      }

      if (data.status === "declined") {
        this.showToast("Call declined.");
        this.hangup(false);
        return;
      }
      if (data.status === "busy") {
        this.showToast("Friend is busy on another call.");
        this.hangup(false);
        return;
      }
      if (data.status === "ended" || data.status === "missed") {
        if (this.state !== "idle") {
          this.showToast("Call ended.");
          this.hangup(false);
        }
        return;
      }

      // Initial or renegotiated answer (for whoever currently has a local offer)
      const me = this.getCurrentUser();
      const myUid = me ? me.uid : "";
      if (data.answer && this.pc && data.answerBy !== myUid) {
        const currentRemoteSdp =
          this.pc.remoteDescription && this.pc.remoteDescription.sdp;
        if (
          this.pc.signalingState === "have-local-offer" &&
          currentRemoteSdp !== data.answer.sdp
        ) {
          try {
            await this.pc.setRemoteDescription(new RTCSessionDescription(data.answer));
            await this.flushCandidateQueue();
          } catch (err) {
            console.warn("Set remote answer warning:", err);
          }
        }
      }

      // Peer handles ICE-restart / camera-on / screen-share renegotiation offers
      if (
        data.offer &&
        this.pc &&
        this.pc.remoteDescription &&
        data.offerBy !== myUid &&
        (data.offerBy || !this.isCaller)
      ) {
        if (
          this.pc.signalingState === "stable" &&
          this.pc.remoteDescription.sdp !== data.offer.sdp
        ) {
          try {
            await this.pc.setRemoteDescription(new RTCSessionDescription(data.offer));
            await this.flushCandidateQueue();
            const newAns = await this.pc.createAnswer();
            await this.pc.setLocalDescription(newAns);
            await updateDoc(callRef, {
              answer: { type: newAns.type, sdp: newAns.sdp },
              answerBy: myUid
            });
          } catch (err) {
            console.warn("Renegotiation answer warning:", err);
          }
        }
      }

      // Sync remote camera off placeholder
      const remoteCamOff = this.isCaller
        ? Boolean(data.calleeCamOff)
        : Boolean(data.callerCamOff);
      this.updateRemoteVideoVisibility(remoteCamOff, partnerProfile);
    });

    const remoteCandCol = this.isCaller ? "calleeCandidates" : "callerCandidates";
    this.unsubRemoteCandidates = onSnapshot(
      collection(this.db, "rooms", roomId, "calls", callId, remoteCandCol),
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== "added") return;
          const cData = change.doc.data();
          const key = `${cData.sdpMid}:${cData.sdpMLineIndex}:${cData.candidate}`;
          if (this.seenCandidateKeys.has(key)) return;
          this.seenCandidateKeys.add(key);

          const candidate = new RTCIceCandidate({
            candidate: cData.candidate,
            sdpMid: cData.sdpMid,
            sdpMLineIndex: cData.sdpMLineIndex
          });

          if (this.pc && this.pc.remoteDescription && this.pc.remoteDescription.type) {
            this.pc.addIceCandidate(candidate).catch(() => {});
          } else {
            this.remoteCandidateQueue.push(candidate);
          }
        });
      }
    );
  }

  async flushCandidateQueue() {
    if (!this.pc || !this.pc.remoteDescription) return;
    while (this.remoteCandidateQueue.length > 0) {
      const cand = this.remoteCandidateQueue.shift();
      try {
        await this.pc.addIceCandidate(cand);
      } catch {
        // Ignore stale candidates
      }
    }
  }

  async flushLocalCandidateQueue(roomId) {
    if (!this.callId || !this.localCandidateQueue || this.localCandidateQueue.length === 0) return;
    const subcol = this.isCaller ? "callerCandidates" : "calleeCandidates";
    const colRef = collection(this.db, "rooms", roomId, "calls", this.callId, subcol);
    const pending = this.localCandidateQueue.splice(0, this.localCandidateQueue.length);
    await Promise.all(
      pending.map((cand) => addDoc(colRef, cand).catch(() => {}))
    );
  }

  enterConnectedState() {
    clearTimeout(this.ringTimeout);
    clearTimeout(this.reconnectTimeout);
    this.stopSynthesizedTone();

    const wasConnected = this.state === "connected";
    this.state = "connected";

    this.outgoingStage.classList.add("hidden");
    this.reconnectBanner.classList.add("hidden");
    this.remoteVideo.play().catch(() => {});
    this.remoteAudio.play().catch(() => {});

    if (!this.durationTimer) {
      this.durationSec = 0;
      this.callTimerEl.textContent = "0:00";
      this.durationTimer = setInterval(() => {
        this.durationSec += 1;
        this.callTimerEl.textContent = formatDuration(this.durationSec);
      }, 1000);
    }

    this.startStatsLoop();

    if (!wasConnected && this.onCallConnectedHook) {
      this.onCallConnectedHook({
        roomId: this.callRoomId,
        callId: this.callId,
        remoteStream: this.remoteStream
      });
    }
  }

  enterReconnectingState() {
    if (this.state === "idle") return;
    this.state = "reconnecting";
    this.reconnectBanner.classList.remove("hidden");
    this.callQualityBadge.textContent = "Reconnecting";

    clearTimeout(this.reconnectTimeout);
    this.reconnectTimeout = setTimeout(() => {
      if (this.state === "reconnecting") {
        this.showToast("Connection lost — call ended.", "error");
        this.hangup(true);
      }
    }, 22000);
  }

  async attemptIceRestart() {
    if (!this.pc || !this.isCaller || !this.callRoomId || !this.callId) return;
    if (this.pc.signalingState !== "stable") return;

    try {
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      await updateDoc(doc(this.db, "rooms", this.callRoomId, "calls", this.callId), {
        offer: { type: offer.type, sdp: offer.sdp }
      });
    } catch (err) {
      console.warn("ICE restart error:", err);
    }
  }

  // ==========================================================================
  // 5. MEDIA CONTROLS: MIC, CAMERA ON/OFF, CAMERA FLIP & RENEGOTIATION
  // ==========================================================================
  async acquireLocalMedia(type) {
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        "Mobile browsers block camera & mic over plain http:// LAN links. Open via an https:// URL (Vercel or an HTTPS tunnel)."
      );
    }

    const constraints = {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video:
        type === "video"
          ? {
              facingMode: this.facingMode,
              width: { ideal: 640, max: 960 },
              height: { ideal: 480, max: 540 },
              frameRate: { ideal: 24, max: 30 }
            }
          : false
    };

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      if (type === "video") {
        // Fallback if ideal 720p/facingMode constraints fail on a device
        try {
          this.localStream = await navigator.mediaDevices.getUserMedia({
            audio: constraints.audio,
            video: true
          });
        } catch {
          // Final fallback: join audio-only if camera is unavailable/busy
          this.localStream = await navigator.mediaDevices.getUserMedia({
            audio: constraints.audio,
            video: false
          });
          this.camOff = true;
          this.showToast("Camera unavailable — joined with audio only.");
        }
      } else {
        throw err;
      }
    }
    this.localVideo.srcObject = this.localStream;
    this.localVideo.classList.toggle("mirrored", this.mirrored);
    const rawVid = this.localStream.getVideoTracks()[0];
    if (rawVid) {
      this.cv.rawTrack = rawVid;
      if (this.cv.hasAnyEffect()) {
        await this.cv.attachRawTrack(rawVid);
      }
    }
  }

  async applyCVOptions(nextOpts) {
    if (this.cvBtn) {
      const predictedActive =
        ("bgMode" in nextOpts ? nextOpts.bgMode !== "none" : this.cv.bgMode !== "none") ||
        ("gesturesEnabled" in nextOpts ? nextOpts.gesturesEnabled : this.cv.gesturesEnabled) ||
        ("autoFrameEnabled" in nextOpts ? nextOpts.autoFrameEnabled : this.cv.autoFrameEnabled);
      this.cvBtn.classList.toggle("cv-active", predictedActive);
    }

    try {
      const rawVid = this.localStream ? this.localStream.getVideoTracks()[0] : null;
      if (rawVid && (!this.cv.rawTrack || !this.cv.sourceVideo.srcObject)) {
        this.cv.rawTrack = rawVid;
      }
      const outputTrack = await this.cv.setOptions(nextOpts);
      if (outputTrack && !this.isSharingScreen) {
        if (this.pc) {
          const sender = this.pc.getSenders().find((s) => s.track && s.track.kind === "video");
          if (sender) {
            await sender.replaceTrack(outputTrack);
          }
        }
        this.localVideo.srcObject = outputTrack === rawVid ? this.localStream : new MediaStream([outputTrack]);
      }
    } catch (err) {
      console.error("CV error:", err);
      this.showToast("Could not start AI Vision effect on this device.", "error");
      if (this.cvStatusLabel) this.cvStatusLabel.textContent = "Unavailable";
    }
  }

  toggleMic() {
    if (!this.localStream) return;
    this.micMuted = !this.micMuted;
    this.localStream.getAudioTracks().forEach((t) => {
      t.enabled = !this.micMuted;
    });
    this.micBtn.classList.toggle("muted-state", this.micMuted);
    this.micLabel.textContent = this.micMuted ? "Unmute" : "Mute";
  }

  async toggleCamera() {
    if (!this.localStream) return;
    let videoTrack = this.localStream.getVideoTracks()[0];

    // If call started as audio-only and user turns camera ON, acquire camera track dynamically
    if (!videoTrack) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: this.facingMode,
            width: { ideal: 640, max: 960 },
            height: { ideal: 480, max: 540 },
            frameRate: { ideal: 24, max: 30 }
          }
        });
        videoTrack = camStream.getVideoTracks()[0];
        this.localStream.addTrack(videoTrack);
        this.localVideo.srcObject = this.localStream;

        if (this.pc) {
          this.pc.addTrack(videoTrack, this.localStream);
          await this.renegotiateOffer();
        }
        this.camOff = false;
      } catch (err) {
        this.showToast(`Could not enable camera: ${err.message}`, "error");
        return;
      }
    } else {
      this.camOff = !this.camOff;
      videoTrack.enabled = !this.camOff;
    }

    this.updateLocalCameraUI();

    if (this.callRoomId && this.callId) {
      const field = this.isCaller ? "callerCamOff" : "calleeCamOff";
      updateDoc(doc(this.db, "rooms", this.callRoomId, "calls", this.callId), {
        [field]: this.camOff
      }).catch(() => {});
    }
  }

  async flipCamera() {
    if (!this.localStream || this.camOff) {
      this.showToast("Turn camera on first to flip lens.");
      return;
    }

    const nextMode = this.facingMode === "user" ? "environment" : "user";
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { exact: nextMode },
          width: { ideal: 640, max: 960 },
          height: { ideal: 480, max: 540 },
          frameRate: { ideal: 24, max: 30 }
        }
      }).catch(() =>
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextMode }
        })
      );

      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const oldTrack = this.localStream.getVideoTracks()[0];
      if (oldTrack) {
        this.localStream.removeTrack(oldTrack);
        oldTrack.stop();
      }
      this.localStream.addTrack(newVideoTrack);
      const outputTrack = await this.cv.attachRawTrack(newVideoTrack);
      const previewTrack = outputTrack || newVideoTrack;
      this.localVideo.srcObject = new MediaStream([previewTrack]);

      if (this.pc && !this.isSharingScreen) {
        const sender = this.pc.getSenders().find((s) => s.track && s.track.kind === "video");
        if (sender) {
          await sender.replaceTrack(previewTrack);
        }
      }

      this.facingMode = nextMode;
      this.mirrored = nextMode === "user";
      this.localVideo.classList.toggle("mirrored", this.mirrored);
    } catch (err) {
      this.showToast("Device only exposed one camera.", "info");
    }
  }

  async renegotiateOffer() {
    if (!this.pc || !this.callRoomId || !this.callId) return;
    if (this.pc.signalingState !== "stable") return;
    const me = this.getCurrentUser();
    try {
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      await updateDoc(doc(this.db, "rooms", this.callRoomId, "calls", this.callId), {
        offer: { type: offer.type, sdp: offer.sdp },
        offerBy: me ? me.uid : ""
      });
    } catch (err) {
      console.warn("Renegotiate warning:", err);
    }
  }

  // ==========================================================================
  // 5.5 STAGE 5: SCREEN SHARE WITH SYSTEM AUDIO + MIC MIXER
  // ==========================================================================
  async startScreenShare(onStoppedCallback) {
    if (!this.pc || this.state === "idle") {
      throw new Error("Connect a call first to share your screen.");
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      throw new Error("Screen sharing is not supported on this mobile browser — use YouTube Sync or desktop Chrome/Edge.");
    }

    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 60 } },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    const screenVideoTrack = displayStream.getVideoTracks()[0];
    const screenAudioTrack = displayStream.getAudioTracks()[0] || null;
    if (!screenVideoTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      throw new Error("No screen video track selected.");
    }

    this.screenStream = displayStream;
    this.isSharingScreen = true;

    // Swap video sender to screen video track
    const videoSender = this.pc
      .getSenders()
      .find((s) => s.track && s.track.kind === "video");

    if (videoSender) {
      await videoSender.replaceTrack(screenVideoTrack);
    } else {
      this.pc.addTrack(screenVideoTrack, displayStream);
      await this.renegotiateOffer();
    }

    // Mix microphone + system audio if user toggled "Also share system audio"
    if (screenAudioTrack && this.localStream) {
      const micTrack = this.localStream.getAudioTracks()[0];
      const audioSender = this.pc
        .getSenders()
        .find((s) => s.track && s.track.kind === "audio");

      if (audioSender && micTrack) {
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          this.mixAudioCtx = new AudioCtx();
          const dest = this.mixAudioCtx.createMediaStreamDestination();

          const micSource = this.mixAudioCtx.createMediaStreamSource(
            new MediaStream([micTrack])
          );
          const sysSource = this.mixAudioCtx.createMediaStreamSource(
            new MediaStream([screenAudioTrack])
          );

          micSource.connect(dest);
          sysSource.connect(dest);

          const mixedTrack = dest.stream.getAudioTracks()[0];
          if (mixedTrack) {
            await audioSender.replaceTrack(mixedTrack);
          }
        } catch (err) {
          console.warn("Audio mix fallback:", err);
        }
      }
    }

    if (this.callRoomId && this.callId) {
      const field = this.isCaller ? "callerCamOff" : "calleeCamOff";
      updateDoc(doc(this.db, "rooms", this.callRoomId, "calls", this.callId), {
        [field]: false
      }).catch(() => {});
    }

    screenVideoTrack.onended = () => {
      this.stopScreenShare();
      if (typeof onStoppedCallback === "function") onStoppedCallback();
    };

    return {
      stream: displayStream,
      hasSystemAudio: Boolean(screenAudioTrack)
    };
  }

  async stopScreenShare() {
    if (!this.isSharingScreen) return;
    this.isSharingScreen = false;

    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      this.screenStream = null;
    }

    if (this.mixAudioCtx && this.mixAudioCtx.state !== "closed") {
      this.mixAudioCtx.close().catch(() => {});
      this.mixAudioCtx = null;
    }

    // Restore original camera & microphone tracks into WebRTC senders
    if (this.pc && this.localStream) {
      const camTrack = this.localStream.getVideoTracks()[0] || null;
      const micTrack = this.localStream.getAudioTracks()[0] || null;

      const videoSender = this.pc
        .getSenders()
        .find((s) => s.track && s.track.kind === "video");
      if (videoSender && camTrack) {
        await videoSender.replaceTrack(camTrack).catch(() => {});
      }

      const audioSender = this.pc
        .getSenders()
        .find((s) => s.track && s.track.kind === "audio");
      if (audioSender && micTrack) {
        await audioSender.replaceTrack(micTrack).catch(() => {});
      }
    }

    if (this.callRoomId && this.callId) {
      const field = this.isCaller ? "callerCamOff" : "calleeCamOff";
      updateDoc(doc(this.db, "rooms", this.callRoomId, "calls", this.callId), {
        [field]: this.camOff
      }).catch(() => {});
    }
  }

  // ==========================================================================
  // 6. UI HELPERS, STATS PANEL, RINGTONE SYNTH & DRAGGABLE PIP
  // ==========================================================================
  prepareCallOverlayUI(partnerProfile, type, showOutgoing) {
    const pName = partnerProfile.displayName || "Friend";
    const pInit = partnerProfile.initials || "FR";

    this.callPartnerName.textContent = pName;
    this.callTimerEl.textContent = showOutgoing ? "Calling…" : "Connecting…";
    this.callQualityBadge.textContent = "STUN/ICE";

    this.outgoingBadge.textContent = type === "video" ? "Video Call" : "Audio Call";
    this.outgoingAvatar.textContent = pInit;
    this.outgoingName.textContent = pName;
    this.outgoingStatus.textContent = "Calling…";
    this.outgoingStage.classList.toggle("hidden", !showOutgoing);

    this.remotePlaceholderAvatar.textContent = pInit;
    this.remotePlaceholderName.textContent = pName;
    this.updateRemoteVideoVisibility(type === "audio", partnerProfile);
    this.updateLocalCameraUI();

    this.micBtn.classList.remove("muted-state");
    this.micLabel.textContent = "Mute";
    this.reconnectBanner.classList.add("hidden");
    this.statsPanel.classList.add("hidden");
    if (window.SakugaFX) window.SakugaFX.paused = true;
    this.callOverlay.classList.remove("hidden");
  }

  updateLocalCameraUI() {
    this.camBtn.classList.toggle("muted-state", this.camOff);
    this.camLabel.textContent = this.camOff ? "Cam On" : "Cam Off";
    this.localCamOffBox.classList.toggle("hidden", !this.camOff);
  }

  updateRemoteVideoVisibility(remoteCamOff, partnerProfile) {
    if (this.callType === "audio" && remoteCamOff) {
      this.remotePlaceholderSub.textContent = "Audio call connected";
      this.remotePlaceholder.classList.remove("hidden");
    } else if (remoteCamOff) {
      this.remotePlaceholderSub.textContent = "Camera is turned off";
      this.remotePlaceholder.classList.remove("hidden");
    } else {
      this.remotePlaceholder.classList.add("hidden");
    }
    if (partnerProfile && partnerProfile.displayName) {
      this.remotePlaceholderName.textContent = partnerProfile.displayName;
    }
  }

  toggleFitMode() {
    this.fitContain = !this.fitContain;
    this.remoteVideo.classList.toggle("fit-contain", this.fitContain);
    this.callFitBtn.textContent = this.fitContain ? "Fill" : "Fit";
  }

  startStatsLoop() {
    clearInterval(this.statsTimer);
    this.statsTimer = setInterval(async () => {
      if (!this.pc) return;
      const panelOpen = this.statsPanel && !this.statsPanel.classList.contains("hidden");
      try {
        const stats = await this.pc.getStats();
        if (!panelOpen) {
          let rttMs = null;
          stats.forEach((report) => {
            if (report.type === "candidate-pair" && report.state === "succeeded" && typeof report.currentRoundTripTime === "number") {
              rttMs = Math.round(report.currentRoundTripTime * 1000);
            }
          });
          if (this.state === "connected" && rttMs != null) {
            this.callQualityBadge.textContent =
              rttMs < 120 ? `Good · ${rttMs}ms` : rttMs < 280 ? `Fair · ${rttMs}ms` : `High RTT · ${rttMs}ms`;
          }
          return;
        }
        let rttMs = null;
        let packetsLost = 0;
        let packetsReceived = 0;
        let width = 0;
        let height = 0;
        let fps = 0;
        let pairInfo = "-";
        const candidates = new Map();

        stats.forEach((report) => {
          if (report.type === "local-candidate" || report.type === "remote-candidate") {
            candidates.set(report.id, report);
          }
        });

        stats.forEach((report) => {
          if (report.type === "candidate-pair" && report.state === "succeeded") {
            if (typeof report.currentRoundTripTime === "number") {
              rttMs = Math.round(report.currentRoundTripTime * 1000);
            }
            const loc = candidates.get(report.localCandidateId);
            const rem = candidates.get(report.remoteCandidateId);
            if (loc && rem) {
              pairInfo = `${loc.candidateType || "?"} ↔ ${rem.candidateType || "?"}`;
            }
          } else if (report.type === "inbound-rtp" && report.kind === "video") {
            packetsLost += report.packetsLost || 0;
            packetsReceived += report.packetsReceived || 0;
            if (report.frameWidth) width = report.frameWidth;
            if (report.frameHeight) height = report.frameHeight;
            if (report.framesPerSecond) fps = Math.round(report.framesPerSecond);
          } else if (report.type === "inbound-rtp" && report.kind === "audio") {
            packetsLost += report.packetsLost || 0;
            packetsReceived += report.packetsReceived || 0;
          }
        });

        const totalPkts = packetsLost + packetsReceived;
        const lossPct = totalPkts > 0 ? ((packetsLost / totalPkts) * 100).toFixed(1) : "0.0";

        this.statConn.textContent = this.pc.connectionState || "-";
        this.statIce.textContent = this.pc.iceConnectionState || "-";
        this.statRtt.textContent = rttMs != null ? `${rttMs} ms` : "-";
        this.statLoss.textContent = `${lossPct}%`;
        this.statRes.textContent = width ? `${width}×${height}${fps ? ` @ ${fps}fps` : ""}` : "Audio only";
        this.statPair.textContent = pairInfo;

        if (this.state === "connected" && rttMs != null) {
          this.callQualityBadge.textContent =
            rttMs < 120 ? `Good · ${rttMs}ms` : rttMs < 280 ? `Fair · ${rttMs}ms` : `High RTT · ${rttMs}ms`;
        }
      } catch {
        // Ignore transient stats errors
      }
    }, 4500);
  }

  setupDraggablePip() {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    this.localPip.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      dragging = true;
      const rect = this.localPip.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      this.localPip.style.right = "auto";
      this.localPip.style.bottom = "auto";
      this.localPip.style.left = `${origLeft}px`;
      this.localPip.style.top = `${origTop}px`;
      this.localPip.setPointerCapture(e.pointerId);
    });

    this.localPip.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const maxX = window.innerWidth - this.localPip.offsetWidth - 8;
      const maxY = window.innerHeight - this.localPip.offsetHeight - 8;
      this.localPip.style.left = `${Math.max(8, Math.min(maxX, origLeft + dx))}px`;
      this.localPip.style.top = `${Math.max(8, Math.min(maxY, origTop + dy))}px`;
    });

    const endDrag = () => {
      dragging = false;
    };
    this.localPip.addEventListener("pointerup", endDrag);
    this.localPip.addEventListener("pointercancel", endDrag);
  }

  startSynthesizedTone(mode) {
    this.stopSynthesizedTone();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.toneCtx = new AudioCtx();

      const playBeep = () => {
        if (!this.toneCtx || this.toneCtx.state === "closed") return;
        const osc = this.toneCtx.createOscillator();
        const gain = this.toneCtx.createGain();
        osc.type = "sine";
        osc.frequency.value = mode === "ringtone" ? 523.25 : 440;
        gain.gain.setValueAtTime(0.06, this.toneCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.toneCtx.currentTime + 0.55);
        osc.connect(gain);
        gain.connect(this.toneCtx.destination);
        osc.start();
        osc.stop(this.toneCtx.currentTime + 0.6);
      };

      playBeep();
      this.toneInterval = setInterval(playBeep, mode === "ringtone" ? 1400 : 2200);
    } catch {
      // Browser blocked autoplay tone before gesture
    }
  }

  stopSynthesizedTone() {
    clearInterval(this.toneInterval);
    this.toneInterval = null;
    if (this.toneCtx && this.toneCtx.state !== "closed") {
      this.toneCtx.close().catch(() => {});
      this.toneCtx = null;
    }
  }

  releaseMedia() {
    this.stopScreenShare();
    if (this.cv) {
      this.cv.dispose();
    }
    if (this.cvPanel) this.cvPanel.classList.add("hidden");
    if (this.cvBtn) this.cvBtn.classList.remove("cv-active");
    if (this.cvStatusLabel) this.cvStatusLabel.textContent = "Off";
    this.cvBgButtons.forEach((b) => b.classList.toggle("active", b.dataset.cvBg === "none"));
    if (this.cvGesturesBtn) {
      this.cvGesturesBtn.classList.remove("active");
      this.cvGesturesBtn.textContent = "Off";
    }
    if (this.cvAutoFrameBtn) {
      this.cvAutoFrameBtn.classList.remove("active");
      this.cvAutoFrameBtn.textContent = "Off";
    }
    if (window.SakugaFX) window.SakugaFX.paused = false;
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    this.localVideo.srcObject = null;
    this.remoteVideo.srcObject = null;
    this.remoteAudio.srcObject = null;
    this.remoteStream = null;
  }

  async hangup(notifyFirestore = true) {
    const rId = this.callRoomId;
    const cId = this.callId;

    clearTimeout(this.ringTimeout);
    clearTimeout(this.reconnectTimeout);
    clearInterval(this.durationTimer);
    clearInterval(this.statsTimer);
    this.durationTimer = null;
    this.statsTimer = null;

    this.stopSynthesizedTone();

    if (this.unsubCallDoc) {
      this.unsubCallDoc();
      this.unsubCallDoc = null;
    }
    if (this.unsubRemoteCandidates) {
      this.unsubRemoteCandidates();
      this.unsubRemoteCandidates = null;
    }

    if (this.onCallEndedHook) {
      this.onCallEndedHook();
    }

    if (this.pc) {
      this.pc.ontrack = null;
      this.pc.onicecandidate = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }

    this.releaseMedia();

    this.state = "idle";
    this.callRoomId = null;
    this.callId = null;
    this.remoteCandidateQueue = [];
    this.seenCandidateKeys.clear();

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    this.callOverlay.classList.add("hidden");
    this.outgoingStage.classList.add("hidden");
    this.reconnectBanner.classList.add("hidden");
    this.remoteVideo.play().catch(() => {});
    this.remoteAudio.play().catch(() => {});

    if (notifyFirestore && rId && cId) {
      try {
        await updateDoc(doc(this.db, "rooms", rId, "calls", cId), {
          status: "ended"
        });
      } catch {
        // Ignore
      }
    }
  }
}
