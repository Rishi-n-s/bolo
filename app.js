// ============================================================================
// app.js — Tether Social Messenger Engine (Stage 1 + Stage 2)
// Stage 1: Email Sign Up/In, Friend Search & Requests, 1-to-1 Chat, Typing,
//          Presence, Seen Receipts, Delete for Both.
// Stage 2: Photos, Videos, Audio Sharing & Voice Notes (Record/Pause/Delete/Send,
//          Waveform, Upload Progress Bar, Lightbox Viewer + Dual Storage Cleanup).
// Security: All user-supplied strings are rendered strictly via textContent.
// ============================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  limitToLast,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import { FIREBASE_CONFIG } from "./app-config.js";
import {
  MAX_MEDIA_BYTES,
  isSupabaseConfigured,
  formatBytes,
  formatDuration,
  detectMediaCategory,
  compressImageIfNeeded,
  startMediaUpload,
  deleteMediaFromStorage,
  uploadProfileAvatar,
  VoiceRecorderController
} from "./media-storage.js";
import { WebRTCCallManager } from "./calls-webrtc.js";
import { WatchTogetherController } from "./watch-together.js";
import { sakugaFX } from "./sakuga-fx.js";

// ============================================================================
// 1. DOM REFERENCES
// ============================================================================
const authView = document.getElementById("auth-view");
const chatView = document.getElementById("chat-view");

const authTabs = document.getElementById("auth-tabs");
const resetHeader = document.getElementById("reset-header");
const backToSigninBtn = document.getElementById("back-to-signin-btn");
const signupFields = document.getElementById("signup-fields");
const signupNameInput = document.getElementById("signup-name");
const signupHandleInput = document.getElementById("signup-handle");
const authEmailInput = document.getElementById("auth-email");
const passwordFieldGroup = document.getElementById("password-field-group");
const authPasswordInput = document.getElementById("auth-password");
const togglePasswordBtn = document.getElementById("toggle-password-btn");
const forgotPasswordRow = document.getElementById("forgot-password-row");
const forgotPasswordBtn = document.getElementById("forgot-password-btn");
const authForm = document.getElementById("auth-form");
const authError = document.getElementById("auth-error");
const authSuccess = document.getElementById("auth-success");
const authSubmitBtn = document.getElementById("auth-submit-btn");
const authSubmitLabel = document.getElementById("auth-submit-label");

const railChatsBtn = document.getElementById("rail-chats-btn");
const railRequestsBtn = document.getElementById("rail-requests-btn");
const railFindBtn = document.getElementById("rail-find-btn");
const railRequestsDot = document.getElementById("rail-requests-dot");
const railSelfAvatar = document.getElementById("rail-self-avatar");
const railCopyHandleBtn = document.getElementById("rail-copy-handle-btn");
const installAppBtn = document.getElementById("install-app-btn");
const newChatPlusBtn = document.getElementById("new-chat-plus-btn");
const chatFilterInput = document.getElementById("chat-filter-input");

const socialSidebar = document.getElementById("social-sidebar");
const selfAvatarBtn = document.getElementById("self-avatar-btn");
const selfAvatar = document.getElementById("self-avatar");
const selfNameEl = document.getElementById("self-name");
const selfHandleEl = document.getElementById("self-handle");
const copyHandleBtn = document.getElementById("copy-handle-btn");
const signoutBtn = document.getElementById("signout-btn");

const profileModal = document.getElementById("profile-modal");
const closeProfileModalBtn = document.getElementById("close-profile-modal-btn");
const profileAvatarPreview = document.getElementById("profile-avatar-preview");
const profilePhotoInput = document.getElementById("profile-photo-input");
const profileUploadBtn = document.getElementById("profile-upload-btn");
const profileRemovePhotoBtn = document.getElementById("profile-remove-photo-btn");
const profilePhotoStatus = document.getElementById("profile-photo-status");
const profileForm = document.getElementById("profile-form");
const profileNameInput = document.getElementById("profile-name-input");
const profileHandleLabel = document.getElementById("profile-handle-label");
const profileEmailLabel = document.getElementById("profile-email-label");
const profileCancelBtn = document.getElementById("profile-cancel-btn");
const profileSaveBtn = document.getElementById("profile-save-btn");

const navChats = document.getElementById("nav-chats");
const navRequests = document.getElementById("nav-requests");
const navFind = document.getElementById("nav-find");
const requestsBadge = document.getElementById("requests-badge");

const panelChats = document.getElementById("panel-chats");
const panelRequests = document.getElementById("panel-requests");
const panelFind = document.getElementById("panel-find");

const chatsList = document.getElementById("chats-list");
const chatsEmpty = document.getElementById("chats-empty");
const gotoAddFriendBtn = document.getElementById("goto-add-friend-btn");

const incomingRequestsList = document.getElementById("incoming-requests-list");
const incomingEmpty = document.getElementById("incoming-empty");
const outgoingRequestsList = document.getElementById("outgoing-requests-list");
const outgoingEmpty = document.getElementById("outgoing-empty");

const friendSearchForm = document.getElementById("friend-search-form");
const friendSearchInput = document.getElementById("friend-search-input");
const friendSearchBtn = document.getElementById("friend-search-btn");
const searchResults = document.getElementById("search-results");
const availableUsersHeading = document.getElementById("available-users-heading");
const refreshUsersBtn = document.getElementById("refresh-users-btn");

const chatStage = document.getElementById("chat-stage");
const noChatSelected = document.getElementById("no-chat-selected");
const activeChatWrap = document.getElementById("active-chat-wrap");
const mobileBackBtn = document.getElementById("mobile-back-btn");

const partnerAvatar = document.getElementById("partner-avatar");
const partnerPresenceDot = document.getElementById("partner-presence-dot");
const partnerNameEl = document.getElementById("partner-name");
const partnerHandleEl = document.getElementById("partner-handle");
const syncStatusText = document.getElementById("sync-status-text");
const typingPill = document.getElementById("typing-pill");
const typingLabel = document.getElementById("typing-label");
const railSyncBadge = document.getElementById("rail-sync-badge");

const messageList = document.getElementById("message-list");
const emptyState = document.getElementById("empty-state");
const jumpLatestBtn = document.getElementById("jump-latest-btn");
const jumpLatestLabel = document.getElementById("jump-latest-label");
const unreadBadge = document.getElementById("unread-badge");

// Stage 2: Upload bar, Voice Recorder, Media Preview & Lightbox DOM
const uploadBar = document.getElementById("upload-bar");
const uploadStatusLabel = document.getElementById("upload-status-label");
const sakugaUploadProgress = document.getElementById("sakuga-upload-progress");
const uploadCancelBtn = document.getElementById("upload-cancel-btn");
const sakugaToast = document.getElementById("sakuga-toast");

const voiceRecordBar = document.getElementById("voice-record-bar");
const voiceLiveDot = document.getElementById("voice-live-dot");
const voiceTimer = document.getElementById("voice-timer");
const voiceWaveCanvas = document.getElementById("voice-wave-canvas");
const voicePauseBtn = document.getElementById("voice-pause-btn");
const voiceCancelBtn = document.getElementById("voice-cancel-btn");
const voiceSendBtn = document.getElementById("voice-send-btn");

const composerForm = document.getElementById("composer-form");
const mediaFileInput = document.getElementById("media-file-input");
const attachMediaBtn = document.getElementById("attach-media-btn");
const recordVoiceBtn = document.getElementById("record-voice-btn");
const messageInput = document.getElementById("message-input");
const charCounter = document.getElementById("char-counter");
const sendBtn = document.getElementById("send-btn");

const mediaPreviewModal = document.getElementById("media-preview-modal");
const mediaPreviewMeta = document.getElementById("media-preview-meta");
const mediaPreviewStage = document.getElementById("media-preview-stage");
const mediaCaptionInput = document.getElementById("media-caption-input");
const closeMediaPreviewBtn = document.getElementById("close-media-preview-btn");
const cancelMediaPreviewBtn = document.getElementById("cancel-media-preview-btn");
const confirmMediaSendBtn = document.getElementById("confirm-media-send-btn");

const lightboxModal = document.getElementById("lightbox-modal");
const lightboxFilename = document.getElementById("lightbox-filename");
const lightboxDownloadLink = document.getElementById("lightbox-download-link");
const closeLightboxBtn = document.getElementById("close-lightbox-btn");
const lightboxStage = document.getElementById("lightbox-stage");

// Stage 3: Poll DOM References
const startAudioCallBtn = document.getElementById("start-audio-call-btn");
const startVideoCallBtn = document.getElementById("start-video-call-btn");
const openPollBtn = document.getElementById("open-poll-btn");
const pollModal = document.getElementById("poll-modal");
const closePollModalBtn = document.getElementById("close-poll-modal-btn");
const cancelPollBtn = document.getElementById("cancel-poll-btn");
const pollForm = document.getElementById("poll-form");
const pollQuestionInput = document.getElementById("poll-question-input");
const pollMediaInput = document.getElementById("poll-media-input");
const pollMediaBtn = document.getElementById("poll-media-btn");
const pollMediaLabel = document.getElementById("poll-media-label");
const pollMediaClearBtn = document.getElementById("poll-media-clear-btn");
const pollOptionCount = document.getElementById("poll-option-count");
const pollOptionsList = document.getElementById("poll-options-list");
const pollAddOptionBtn = document.getElementById("poll-add-option-btn");
const submitPollBtn = document.getElementById("submit-poll-btn");

const deleteModal = document.getElementById("delete-modal");
const cancelDeleteBtn = document.getElementById("cancel-delete-btn");
const confirmDeleteBtn = document.getElementById("confirm-delete-btn");
const toastStack = document.getElementById("toast-stack");

// ============================================================================
// 2. INITIALIZE FIREBASE & STATE
// ============================================================================
const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

let authMode = "signin";
let isCompletingSignup = false;

let currentUser = null;
let myProfile = null;

const roomsMap = new Map();
const incomingRequestsMap = new Map();
const outgoingRequestsMap = new Map();

let unsubRooms = null;
let unsubIncomingReqs = null;
let unsubOutgoingReqs = null;

let activeRoomId = null;
let activePartner = null;
let unsubMessages = null;
let unsubPresence = null;
let heartbeatTimer = null;
let typingIdleTimer = null;
let isLocalTyping = false;

let isScrolledUp = false;
let unreadWhileScrolled = 0;
let initialSnapshotDone = false;
let pendingDeleteTarget = null; // { id, storagePath }

// Stage 2 & 3 Runtime State
let pendingMediaFile = null;
let previewObjectUrl = null;
let activeUploadHandle = null;
let activeAudioPlayback = null;
let pendingPollMediaFile = null;

const messageCache = new Map();

// ============================================================================
// 3. SAFE DOM & SVG ICON HELPERS (Zero innerHTML)
// ============================================================================
function showToast(text, kind = "info") {
  if (kind !== "error" && sakugaToast && typeof sakugaToast.show === "function") {
    sakugaToast.show(text);
    return;
  }
  const item = document.createElement("div");
  item.className = kind === "error" ? "toast-item error" : "toast-item";
  item.textContent = text;
  toastStack.appendChild(item);
  setTimeout(() => item.remove(), 3600);
}

function showAuthError(text) {
  if (!text) {
    authError.classList.add("hidden");
    authError.textContent = "";
    return;
  }
  showAuthSuccess("");
  authError.textContent = text;
  authError.classList.remove("hidden");
}

function showAuthSuccess(text) {
  if (!text) {
    authSuccess.classList.add("hidden");
    authSuccess.textContent = "";
    return;
  }
  authError.classList.add("hidden");
  authError.textContent = "";
  authSuccess.textContent = text;
  authSuccess.classList.remove("hidden");
}

function sanitizeHandle(raw) {
  return (raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 24);
}

function computeInitials(name) {
  const parts = (name || "User").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return (parts[0] || "US").slice(0, 2).toUpperCase();
}

function getPairRoomId(uidA, uidB) {
  return [uidA, uidB].sort().join("_");
}

function createSvgIcon(kind) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const size = kind === "play" || kind === "pause" ? "16" : kind === "trash" || kind === "expand" || kind === "download" ? "15" : "13";
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("fill", kind === "play" || kind === "pause" ? "currentColor" : "none");
  svg.setAttribute("stroke", kind === "play" || kind === "pause" ? "none" : "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const addPath = (d) => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  };

  if (kind === "trash") {
    addPath("M3 6h18");
    addPath("M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2");
    addPath("M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6");
  } else if (kind === "check") {
    addPath("M20 6L9 17l-5-5");
  } else if (kind === "double-check") {
    addPath("M18 6L7 17l-5-5");
    addPath("M22 10l-7.5 7.5L13 16");
  } else if (kind === "play") {
    addPath("M6 4l14 8-14 8V4z");
  } else if (kind === "pause") {
    addPath("M6 4h4v16H6z");
    addPath("M14 4h4v16h-4z");
  } else if (kind === "expand") {
    addPath("M15 3h6v6");
    addPath("M9 21H3v-6");
    addPath("M21 3l-7 7");
    addPath("M3 21l7-7");
  } else if (kind === "download") {
    addPath("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4");
    addPath("M7 10l5 5 5-5");
    addPath("M12 15V3");
  } else if (kind === "close") {
    addPath("M18 6L6 18");
    addPath("M6 6l12 12");
  }
  return svg;
}

// ============================================================================
// 4. AUTHENTICATION: SIGN IN, CREATE ACCOUNT & FORGOT PASSWORD
// ============================================================================
let resetCooldownTimer = null;

function setAuthMode(mode) {
  authMode = mode; // "signin" | "signup" | "reset"
  const isSignup = mode === "signup";
  const isReset = mode === "reset";

  clearInterval(resetCooldownTimer);
  authSubmitBtn.disabled = false;

  authTabs.classList.toggle("hidden", isReset);
  resetHeader.classList.toggle("hidden", !isReset);
  signupFields.classList.toggle("hidden", !isSignup);
  passwordFieldGroup.classList.toggle("hidden", isReset);
  forgotPasswordRow.classList.toggle("hidden", mode !== "signin");

  if (!isReset && "selected" in authTabs) {
    authTabs.selected = isSignup ? 1 : 0;
  }

  authPasswordInput.required = !isReset;
  authPasswordInput.autocomplete = isSignup ? "new-password" : "current-password";
  authSubmitLabel.textContent = isReset
    ? "Send Reset Link"
    : isSignup
    ? "Create Account"
    : "Sign In";

  showAuthError("");
  showAuthSuccess("");
}

authTabs.addEventListener("change", (e) => {
  const val = e.detail && e.detail.value;
  if (val === "signup" || val === "signin") {
    setAuthMode(val);
  }
});
forgotPasswordBtn.addEventListener("click", () => {
  setAuthMode("reset");
  authEmailInput.focus();
});
backToSigninBtn.addEventListener("click", () => setAuthMode("signin"));

signupNameInput.addEventListener("input", () => {
  if (!signupHandleInput.dataset.touched) {
    signupHandleInput.value = sanitizeHandle(signupNameInput.value);
  }
});

signupHandleInput.addEventListener("input", () => {
  signupHandleInput.dataset.touched = "true";
  signupHandleInput.value = sanitizeHandle(signupHandleInput.value);
});

togglePasswordBtn.addEventListener("click", () => {
  const showing = authPasswordInput.type === "text";
  authPasswordInput.type = showing ? "password" : "text";
  togglePasswordBtn.textContent = showing ? "Show" : "Hide";
});

async function claimUniqueHandle(desiredHandle, uid) {
  let candidate = sanitizeHandle(desiredHandle);
  if (candidate.length < 3) {
    candidate = `user_${uid.slice(0, 5).toLowerCase()}`;
  }
  const firstSnap = await getDoc(doc(db, "handles", candidate));
  if (!firstSnap.exists() || firstSnap.data().uid === uid) {
    return candidate;
  }
  const fallback = `${candidate.slice(0, 18)}${Math.floor(100 + Math.random() * 900)}`;
  showToast(`@${candidate} was taken — assigned @${fallback}`);
  return fallback;
}

async function ensureUserProfile(user, preferredName = "", preferredHandle = "") {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  if (snap.exists()) return snap.data();

  const emailLower = (user.email || "").trim().toLowerCase();
  const displayName = (
    preferredName ||
    user.displayName ||
    emailLower.split("@")[0] ||
    "User"
  ).trim().slice(0, 40);

  const baseHandle = preferredHandle || emailLower.split("@")[0] || displayName;
  const finalHandle = await claimUniqueHandle(baseHandle, user.uid);
  const initials = computeInitials(displayName);

  const profileData = {
    uid: user.uid,
    displayName,
    handle: finalHandle,
    emailLower,
    initials,
    createdAt: serverTimestamp()
  };

  const batch = writeBatch(db);
  batch.set(doc(db, "handles", finalHandle), { uid: user.uid });
  batch.set(userRef, profileData);
  await batch.commit();
  return profileData;
}

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = authEmailInput.value.trim();
  const password = authPasswordInput.value;

  if (!email) {
    showAuthError("Please enter your email address.");
    return;
  }

  // Forgot Password flow
  if (authMode === "reset") {
    showAuthError("");
    showAuthSuccess("");
    authSubmitBtn.disabled = true;
    authSubmitLabel.textContent = "Sending link…";

    try {
      await sendPasswordResetEmail(auth, email);
      showAuthSuccess(
        `Password reset link sent to ${email}. Check your inbox (and Spam folder), then click "Back to Sign In".`
      );
      let remaining = 30;
      authSubmitLabel.textContent = `Resend in ${remaining}s`;
      clearInterval(resetCooldownTimer);
      resetCooldownTimer = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          clearInterval(resetCooldownTimer);
          authSubmitBtn.disabled = false;
          authSubmitLabel.textContent = "Send Reset Link";
        } else {
          authSubmitLabel.textContent = `Resend in ${remaining}s`;
        }
      }, 1000);
    } catch (err) {
      authSubmitBtn.disabled = false;
      authSubmitLabel.textContent = "Send Reset Link";
      let msg = "Could not send password reset email.";
      if (err.code === "auth/invalid-email") {
        msg = "Please enter a valid email address.";
      } else if (err.code === "auth/user-not-found") {
        msg = "No account found with that email address.";
      } else if (err.code === "auth/too-many-requests") {
        msg = "Too many reset requests. Please wait a few minutes and try again.";
      }
      showAuthError(msg);
    }
    return;
  }

  if (!password) {
    showAuthError("Please enter your email address and password.");
    return;
  }

  if (authMode === "signup") {
    const nameVal = signupNameInput.value.trim();
    const handleVal = sanitizeHandle(signupHandleInput.value);
    if (!nameVal) {
      showAuthError("Please enter your display name.");
      return;
    }
    if (handleVal.length < 3) {
      showAuthError("Username handle must be at least 3 letters or numbers.");
      return;
    }
    if (password.length < 6) {
      showAuthError("Password must be at least 6 characters.");
      return;
    }
  }

  showAuthError("");
  authSubmitBtn.disabled = true;
  authSubmitLabel.textContent = authMode === "signup" ? "Creating account…" : "Signing in…";

  try {
    await setPersistence(auth, browserLocalPersistence);
    if (authMode === "signup") {
      isCompletingSignup = true;
      const displayName = signupNameInput.value.trim();
      const desiredHandle = sanitizeHandle(signupHandleInput.value);
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName });
      myProfile = await ensureUserProfile(cred.user, displayName, desiredHandle);
      isCompletingSignup = false;
      authPasswordInput.value = "";
      bootSignedInUser(cred.user, myProfile);
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      authPasswordInput.value = "";
    }
  } catch (err) {
    isCompletingSignup = false;
    let msg = err.message || "Authentication failed.";
    if (err.code === "auth/email-already-in-use") {
      msg = "That email is already registered. Switch to Sign In above.";
    } else if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" || err.code === "auth/user-not-found") {
      msg = "Incorrect email or password.";
    } else if (err.code === "auth/invalid-email") {
      msg = "Please enter a valid email address.";
    } else if (err.code === "auth/weak-password") {
      msg = "Password should be at least 6 characters.";
    } else if (err.code === "auth/operation-not-allowed") {
      msg = "Email/Password sign-in is disabled in Firebase Console -> Authentication -> Sign-in method.";
    } else if (err.code === "auth/too-many-requests") {
      msg = "Too many attempts. Please wait a moment and try again.";
    } else if (err.code === "auth/network-request-failed") {
      msg = "Network error reaching Firebase Auth. Check your connection.";
    }
    showAuthError(msg);
  } finally {
    authSubmitBtn.disabled = false;
    authSubmitLabel.textContent = authMode === "signup" ? "Create Account" : "Sign In";
  }
});

const SESSION_CACHE_KEY = "bolo_cached_profile_v1";

function readCachedSessionProfile() {
  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.uid && parsed.handle ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedSessionProfile(profile) {
  if (!profile || !profile.uid) return;
  try {
    localStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({
        uid: profile.uid,
        displayName: profile.displayName || "User",
        handle: profile.handle,
        emailLower: profile.emailLower || "",
        initials: profile.initials || computeInitials(profile.displayName || "User"),
        photoURL: profile.photoURL || "",
        photoPath: profile.photoPath || ""
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function clearCachedSessionProfile() {
  try {
    localStorage.removeItem(SESSION_CACHE_KEY);
  } catch {
    // Ignore
  }
}

// Optimistically show the chat shell immediately on reload if a session was cached
const cachedStartupProfile = readCachedSessionProfile();
let hasBootedCurrentSession = false;
if (cachedStartupProfile) {
  myProfile = cachedStartupProfile;
  authView.classList.add("hidden");
  chatView.classList.remove("hidden");
}

onAuthStateChanged(auth, async (user) => {
  if (isCompletingSignup) return;
  if (!user) {
    hasBootedCurrentSession = false;
    clearCachedSessionProfile();
    teardownAllListeners();
    currentUser = null;
    myProfile = null;
    chatView.classList.add("hidden");
    authView.classList.remove("hidden");
    return;
  }

  const cached = readCachedSessionProfile();
  if (cached && cached.uid === user.uid) {
    bootSignedInUser(user, cached, true);
    ensureUserProfile(user)
      .then((freshProfile) => {
        if (!currentUser || currentUser.uid !== user.uid) return;
        myProfile = freshProfile;
        cacheUserProfile(freshProfile);
        writeCachedSessionProfile(freshProfile);
        renderSelfIdentityUI();
      })
      .catch(() => {});
    return;
  }

  try {
    const profile = await ensureUserProfile(user);
    bootSignedInUser(user, profile, false);
  } catch (err) {
    console.error("Profile load error:", err);
    showAuthError("Signed in, but could not access Firestore. Ensure firestore.rules are published.");
  }
});

const userProfilesCache = new Map();
const pendingProfileFetches = new Set();

function setAvatarContent(el, initials, photoURL) {
  if (!el) return;
  el.replaceChildren();
  if (photoURL) {
    const img = document.createElement("img");
    img.src = photoURL;
    img.alt = "Profile photo";
    img.loading = "lazy";
    el.appendChild(img);
  } else {
    el.textContent = initials || "--";
  }
}

function cacheUserProfile(profile) {
  if (profile && profile.uid) {
    userProfilesCache.set(profile.uid, profile);
  }
}

async function ensurePartnerProfileCached(uid) {
  if (!uid || userProfilesCache.has(uid) || pendingProfileFetches.has(uid)) return;
  pendingProfileFetches.add(uid);
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (snap.exists()) {
      const data = snap.data();
      cacheUserProfile(data);
      renderChatsList();
      if (activePartner && activePartner.uid === uid) {
        activePartner = { ...activePartner, ...data };
        setAvatarContent(
          partnerAvatar,
          activePartner.initials || computeInitials(activePartner.displayName),
          activePartner.photoURL
        );
        partnerNameEl.textContent = activePartner.displayName;
      }
    }
  } catch {
    // Ignore background profile fetch failures
  } finally {
    pendingProfileFetches.delete(uid);
  }
}

function renderSelfIdentityUI() {
  if (!myProfile) return;
  const myInit = myProfile.initials || computeInitials(myProfile.displayName);
  setAvatarContent(selfAvatar, myInit, myProfile.photoURL);
  setAvatarContent(railSelfAvatar, myInit, myProfile.photoURL);
  selfNameEl.textContent = myProfile.displayName;
  selfHandleEl.textContent = `@${myProfile.handle}`;
}

function bootSignedInUser(user, profile, isFastRestore = false) {
  currentUser = user;
  myProfile = profile;
  cacheUserProfile(profile);
  writeCachedSessionProfile(profile);

  renderSelfIdentityUI();

  authView.classList.add("hidden");
  chatView.classList.remove("hidden");

  if (!hasBootedCurrentSession) {
    hasBootedCurrentSession = true;
    subscribeToMyRooms();
    subscribeToFriendRequests();
    if (!isFastRestore) {
      sakugaFX.speedLinesFlash("#21c063");
    }
  }
}

function openProfileModal() {
  if (!myProfile || !currentUser || !profileModal) return;
  const myInit = myProfile.initials || computeInitials(myProfile.displayName);
  setAvatarContent(profileAvatarPreview, myInit, myProfile.photoURL);
  if (profileRemovePhotoBtn) {
    profileRemovePhotoBtn.classList.toggle("hidden", !myProfile.photoURL);
  }
  if (profileNameInput) profileNameInput.value = myProfile.displayName || "";
  if (profileHandleLabel) profileHandleLabel.textContent = `@${myProfile.handle}`;
  if (profileEmailLabel) profileEmailLabel.textContent = currentUser.email || myProfile.emailLower || "";
  if (profilePhotoStatus) {
    profilePhotoStatus.textContent = "JPG, PNG, or WebP. Shown to your friends in chats & search.";
  }
  profileModal.classList.remove("hidden");
}

function closeProfileModal() {
  if (profileModal) profileModal.classList.add("hidden");
}

if (selfAvatarBtn) selfAvatarBtn.addEventListener("click", openProfileModal);
if (closeProfileModalBtn) closeProfileModalBtn.addEventListener("click", closeProfileModal);
if (profileCancelBtn) profileCancelBtn.addEventListener("click", closeProfileModal);
if (profileModal) {
  profileModal.addEventListener("click", (e) => {
    if (e.target === profileModal) closeProfileModal();
  });
}

if (profileUploadBtn && profilePhotoInput) {
  profileUploadBtn.addEventListener("click", () => profilePhotoInput.click());
  profilePhotoInput.addEventListener("change", async () => {
    const file = profilePhotoInput.files && profilePhotoInput.files[0];
    profilePhotoInput.value = "";
    if (!file || !currentUser || !myProfile) return;

    profileUploadBtn.disabled = true;
    profileUploadBtn.textContent = "Uploading…";
    if (profilePhotoStatus) profilePhotoStatus.textContent = "Compressing and uploading photo…";

    try {
      const oldPath = myProfile.photoPath;
      const { photoURL, storagePath } = await uploadProfileAvatar(file, currentUser.uid);

      await updateDoc(doc(db, "users", currentUser.uid), {
        photoURL,
        photoPath: storagePath
      });
      await updateProfile(currentUser, { photoURL }).catch(() => {});

      if (oldPath && oldPath !== storagePath) {
        deleteMediaFromStorage(oldPath).catch(() => {});
      }

      myProfile = { ...myProfile, photoURL, photoPath: storagePath };
      cacheUserProfile(myProfile);
      renderSelfIdentityUI();
      setAvatarContent(
        profileAvatarPreview,
        myProfile.initials || computeInitials(myProfile.displayName),
        photoURL
      );
      if (profileRemovePhotoBtn) profileRemovePhotoBtn.classList.remove("hidden");
      if (profilePhotoStatus) profilePhotoStatus.textContent = "Profile photo updated!";
      if (profileAvatarPreview) {
        const rect = profileAvatarPreview.getBoundingClientRect();
        sakugaFX.lightningArcBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, "#25d366");
      }
      showToast("Profile photo updated!");
    } catch (err) {
      console.error("Avatar upload failed:", err);
      if (profilePhotoStatus) profilePhotoStatus.textContent = err.message || "Upload failed.";
      showToast(err.message || "Could not upload profile photo.", "error");
    } finally {
      profileUploadBtn.disabled = false;
      profileUploadBtn.textContent = "Upload Photo";
    }
  });
}

if (profileRemovePhotoBtn) {
  profileRemovePhotoBtn.addEventListener("click", async () => {
    if (!currentUser || !myProfile || !myProfile.photoURL) return;
    profileRemovePhotoBtn.disabled = true;
    try {
      const oldPath = myProfile.photoPath;
      await updateDoc(doc(db, "users", currentUser.uid), {
        photoURL: "",
        photoPath: ""
      });
      await updateProfile(currentUser, { photoURL: "" }).catch(() => {});
      if (oldPath) deleteMediaFromStorage(oldPath).catch(() => {});

      myProfile = { ...myProfile, photoURL: "", photoPath: "" };
      cacheUserProfile(myProfile);
      renderSelfIdentityUI();
      setAvatarContent(
        profileAvatarPreview,
        myProfile.initials || computeInitials(myProfile.displayName),
        ""
      );
      profileRemovePhotoBtn.classList.add("hidden");
      showToast("Profile photo removed.");
    } catch (err) {
      console.error("Remove avatar failed:", err);
      showToast("Could not remove profile photo.", "error");
    } finally {
      profileRemovePhotoBtn.disabled = false;
    }
  });
}

if (profileForm) {
  profileForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentUser || !myProfile) return;
    const nextName = (profileNameInput.value || "").trim().slice(0, 40);
    if (!nextName) {
      showToast("Display name cannot be empty.", "error");
      return;
    }

    profileSaveBtn.disabled = true;
    profileSaveBtn.textContent = "Saving…";
    try {
      const nextInitials = computeInitials(nextName);
      await updateDoc(doc(db, "users", currentUser.uid), {
        displayName: nextName,
        initials: nextInitials
      });
      await updateProfile(currentUser, { displayName: nextName }).catch(() => {});

      myProfile = { ...myProfile, displayName: nextName, initials: nextInitials };
      cacheUserProfile(myProfile);
      renderSelfIdentityUI();
      closeProfileModal();
      showToast("Profile saved!");
    } catch (err) {
      console.error("Profile save failed:", err);
      showToast("Could not save profile.", "error");
    } finally {
      profileSaveBtn.disabled = false;
      profileSaveBtn.textContent = "Save Profile";
    }
  });
}

async function copyOwnHandle() {
  if (!myProfile) return;
  try {
    await navigator.clipboard.writeText(`@${myProfile.handle}`);
    showToast(`Copied @${myProfile.handle} to clipboard`);
  } catch {
    showToast(`Your handle is @${myProfile.handle}`);
  }
}

copyHandleBtn.addEventListener("click", copyOwnHandle);
if (railCopyHandleBtn) railCopyHandleBtn.addEventListener("click", openProfileModal);

signoutBtn.addEventListener("click", async () => {
  stopActiveAudioPlayback();
  voiceRecorder.cancel();
  await publishRoomPresence(false, false);
  teardownAllListeners();
  await signOut(auth);
});

function teardownAllListeners() {
  callManager.clearAllWatchers();
  teardownActiveRoom();
  if (unsubRooms) { unsubRooms(); unsubRooms = null; }
  if (unsubIncomingReqs) { unsubIncomingReqs(); unsubIncomingReqs = null; }
  if (unsubOutgoingReqs) { unsubOutgoingReqs(); unsubOutgoingReqs = null; }
  roomsMap.clear();
  incomingRequestsMap.clear();
  outgoingRequestsMap.clear();
  chatsList.replaceChildren();
  incomingRequestsList.replaceChildren();
  outgoingRequestsList.replaceChildren();
  searchResults.replaceChildren();
  availableUsersCache = [];
  availableUsersLoaded = false;
}

// ============================================================================
// 5. SIDEBAR NAVIGATION: CHATS | REQUESTS | ADD FRIEND
// ============================================================================
function switchSidebarTab(panelName) {
  const tabs = [
    { btn: navChats, railBtn: railChatsBtn, panel: panelChats, key: "chats" },
    { btn: navRequests, railBtn: railRequestsBtn, panel: panelRequests, key: "requests" },
    { btn: navFind, railBtn: railFindBtn, panel: panelFind, key: "find" }
  ];
  tabs.forEach(({ btn, railBtn, panel, key }) => {
    const active = key === panelName;
    btn.classList.toggle("active", active);
    if (railBtn) railBtn.classList.toggle("active", active);
    panel.classList.toggle("hidden", !active);
  });
  if (panelName === "find") {
    loadAvailableUsers();
    friendSearchInput.focus();
  }
}

navChats.addEventListener("click", () => switchSidebarTab("chats"));
navRequests.addEventListener("click", () => switchSidebarTab("requests"));
navFind.addEventListener("click", () => switchSidebarTab("find"));
gotoAddFriendBtn.addEventListener("click", () => switchSidebarTab("find"));

if (railChatsBtn) railChatsBtn.addEventListener("click", () => switchSidebarTab("chats"));
if (railRequestsBtn) railRequestsBtn.addEventListener("click", () => switchSidebarTab("requests"));
if (railFindBtn) railFindBtn.addEventListener("click", () => switchSidebarTab("find"));
if (newChatPlusBtn) newChatPlusBtn.addEventListener("click", () => switchSidebarTab("find"));
if (chatFilterInput) chatFilterInput.addEventListener("input", () => renderChatsList());

mobileBackBtn.addEventListener("click", () => {
  chatStage.classList.add("mobile-hidden");
  socialSidebar.classList.remove("mobile-hidden");
});

// ============================================================================
// 6. FRIEND SEARCH & REQUESTS
// ============================================================================
let availableUsersCache = [];
let availableUsersLoaded = false;
let isLoadingAvailableUsers = false;

async function loadAvailableUsers(force = false) {
  if (!currentUser || !myProfile) return;
  if (isLoadingAvailableUsers) return;
  if (availableUsersLoaded && !force) {
    renderAvailableUsers();
    return;
  }

  isLoadingAvailableUsers = true;
  if (refreshUsersBtn) refreshUsersBtn.disabled = true;
  if (!availableUsersLoaded) renderAvailableUsers();

  try {
    const snap = await getDocs(query(collection(db, "users"), limit(100)));
    const users = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (data && data.uid) {
        cacheUserProfile(data);
        if (data.uid !== currentUser.uid) {
          users.push(data);
        }
      }
    });
    users.sort((a, b) =>
      (a.displayName || a.handle || "").localeCompare(b.displayName || b.handle || "", undefined, {
        sensitivity: "base"
      })
    );
    availableUsersCache = users;
    availableUsersLoaded = true;
  } catch (err) {
    console.error("Load available users error:", err);
    showToast("Could not load available users.", "error");
  } finally {
    isLoadingAvailableUsers = false;
    if (refreshUsersBtn) refreshUsersBtn.disabled = false;
    renderAvailableUsers();
  }
}

function renderAvailableUsers() {
  if (!currentUser) return;
  searchResults.replaceChildren();

  if (isLoadingAvailableUsers && !availableUsersLoaded) {
    if (availableUsersHeading) availableUsersHeading.textContent = "Available Users";
    const loadingMsg = document.createElement("p");
    loadingMsg.className = "muted-note";
    loadingMsg.textContent = "Loading available users...";
    searchResults.appendChild(loadingMsg);
    return;
  }

  const raw = friendSearchInput.value.trim().toLowerCase();
  const handleQuery = raw.replace(/^@/, "");

  const filtered = availableUsersCache.filter((user) => {
    if (!raw) return true;
    const name = (user.displayName || "").toLowerCase();
    const handle = (user.handle || "").toLowerCase();
    const email = (user.emailLower || "").toLowerCase();
    return name.includes(raw) || handle.includes(handleQuery) || email.includes(raw);
  });

  if (availableUsersHeading) {
    availableUsersHeading.textContent = raw
      ? `Matching Users (${filtered.length})`
      : `Available Users (${filtered.length})`;
  }

  if (filtered.length === 0) {
    const emptyMsg = document.createElement("p");
    emptyMsg.className = "muted-note";
    emptyMsg.textContent = raw
      ? "No match in loaded users. Press Search to look up exact email or @username."
      : "No other users registered yet.";
    searchResults.appendChild(emptyMsg);
    return;
  }

  filtered.forEach((user) => {
    searchResults.appendChild(buildSearchResultCard(user));
  });
}

friendSearchInput.addEventListener("input", () => {
  if (!currentUser || !myProfile) return;
  if (!availableUsersLoaded) {
    loadAvailableUsers();
  } else {
    renderAvailableUsers();
  }
});

if (refreshUsersBtn) {
  refreshUsersBtn.addEventListener("click", () => {
    loadAvailableUsers(true);
  });
}

friendSearchForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser || !myProfile) return;

  const raw = friendSearchInput.value.trim().toLowerCase();
  if (!raw) {
    await loadAvailableUsers(true);
    return;
  }

  renderAvailableUsers();

  friendSearchBtn.disabled = true;
  try {
    const usersCol = collection(db, "users");
    const q =
      raw.includes("@") && !raw.startsWith("@")
        ? query(usersCol, where("emailLower", "==", raw), limit(5))
        : query(usersCol, where("handle", "==", sanitizeHandle(raw.replace(/^@/, ""))), limit(5));

    const snap = await getDocs(q);
    if (!snap.empty) {
      let added = false;
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data && data.uid && data.uid !== currentUser.uid) {
          if (!availableUsersCache.some((u) => u.uid === data.uid)) {
            availableUsersCache.push(data);
            added = true;
          }
        }
      });
      if (added) {
        availableUsersCache.sort((a, b) =>
          (a.displayName || a.handle || "").localeCompare(
            b.displayName || b.handle || "",
            undefined,
            { sensitivity: "base" }
          )
        );
      }
      renderAvailableUsers();
    }
  } catch (err) {
    console.error("Search error:", err);
    showToast("Search failed.", "error");
  } finally {
    friendSearchBtn.disabled = false;
  }
});

function buildSearchResultCard(target) {
  const card = document.createElement("div");
  card.className = "friend-card";

  const left = document.createElement("div");
  left.className = "friend-card-left";

  const avatar = document.createElement("div");
  avatar.className = "avatar-badge";
  setAvatarContent(
    avatar,
    target.initials || computeInitials(target.displayName),
    target.photoURL
  );

  const info = document.createElement("div");
  info.className = "friend-card-info";

  const nameEl = document.createElement("div");
  nameEl.className = "friend-card-name";
  nameEl.textContent = target.displayName;

  const subEl = document.createElement("div");
  subEl.className = "friend-card-sub";
  subEl.textContent = `@${target.handle}`;

  info.appendChild(nameEl);
  info.appendChild(subEl);
  left.appendChild(avatar);
  left.appendChild(info);
  card.appendChild(left);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const pairRoomId = getPairRoomId(currentUser.uid, target.uid);
  const incomingReqId = `${target.uid}_${currentUser.uid}`;
  const outgoingReqId = `${currentUser.uid}_${target.uid}`;

  if (target.uid === currentUser.uid) {
    const tag = document.createElement("span");
    tag.className = "mono-meta";
    tag.textContent = "You";
    actions.appendChild(tag);
  } else if (roomsMap.has(pairRoomId)) {
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "mini-btn accept";
    openBtn.textContent = "Open Chat";
    openBtn.addEventListener("click", () => {
      switchSidebarTab("chats");
      openRoom(pairRoomId);
    });
    actions.appendChild(openBtn);
  } else if (incomingRequestsMap.has(incomingReqId)) {
    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.className = "mini-btn accept";
    acceptBtn.textContent = "Accept";
    acceptBtn.addEventListener("click", () =>
      acceptFriendRequest(incomingReqId, incomingRequestsMap.get(incomingReqId))
    );
    actions.appendChild(acceptBtn);
  } else if (outgoingRequestsMap.has(outgoingReqId)) {
    const pendingTag = document.createElement("span");
    pendingTag.className = "mono-meta";
    pendingTag.textContent = "Requested";
    actions.appendChild(pendingTag);
  } else {
    const reqBtn = document.createElement("button");
    reqBtn.type = "button";
    reqBtn.className = "mini-btn accept";
    reqBtn.textContent = "Add Friend";
    reqBtn.addEventListener("click", async () => {
      reqBtn.disabled = true;
      await sendFriendRequest(target);
      reqBtn.textContent = "Sent";
    });
    actions.appendChild(reqBtn);
  }

  card.appendChild(actions);
  return card;
}

async function sendFriendRequest(target) {
  if (!currentUser || !myProfile) return;
  const reqId = `${currentUser.uid}_${target.uid}`;
  try {
    await setDoc(doc(db, "friend_requests", reqId), {
      fromUid: currentUser.uid,
      fromName: myProfile.displayName,
      fromHandle: myProfile.handle,
      fromInitials: myProfile.initials,
      toUid: target.uid,
      toName: target.displayName,
      toHandle: target.handle,
      toInitials: target.initials || computeInitials(target.displayName),
      status: "pending",
      createdAt: serverTimestamp()
    });
    showToast(`Friend request sent to ${target.displayName}`);
  } catch (err) {
    console.error("Send request failed:", err);
    showToast("Could not send friend request.", "error");
  }
}

function subscribeToFriendRequests() {
  if (!currentUser) return;
  const reqCol = collection(db, "friend_requests");

  unsubIncomingReqs = onSnapshot(
    query(reqCol, where("toUid", "==", currentUser.uid)),
    (snap) => {
      incomingRequestsMap.clear();
      snap.forEach((d) => {
        if (d.data().status === "pending") incomingRequestsMap.set(d.id, d.data());
      });
      renderFriendRequests();
    }
  );

  unsubOutgoingReqs = onSnapshot(
    query(reqCol, where("fromUid", "==", currentUser.uid)),
    (snap) => {
      outgoingRequestsMap.clear();
      snap.forEach((d) => {
        if (d.data().status === "pending") outgoingRequestsMap.set(d.id, d.data());
      });
      renderFriendRequests();
    }
  );
}

function renderFriendRequests() {
  const count = incomingRequestsMap.size;
  if (count > 0) {
    requestsBadge.textContent = String(count);
    requestsBadge.classList.remove("hidden");
    if (railRequestsDot) {
      railRequestsDot.textContent = String(count);
      railRequestsDot.classList.remove("hidden");
    }
  } else {
    requestsBadge.classList.add("hidden");
    if (railRequestsDot) railRequestsDot.classList.add("hidden");
  }

  incomingRequestsList.replaceChildren();
  incomingEmpty.classList.toggle("hidden", incomingRequestsMap.size > 0);
  incomingRequestsMap.forEach((req, reqId) => {
    const card = document.createElement("div");
    card.className = "friend-card";

    const left = document.createElement("div");
    left.className = "friend-card-left";

    const av = document.createElement("div");
    av.className = "avatar-badge";
    av.textContent = req.fromInitials || computeInitials(req.fromName);

    const info = document.createElement("div");
    info.className = "friend-card-info";

    const name = document.createElement("div");
    name.className = "friend-card-name";
    name.textContent = req.fromName;

    const sub = document.createElement("div");
    sub.className = "friend-card-sub";
    sub.textContent = `@${req.fromHandle}`;

    info.appendChild(name);
    info.appendChild(sub);
    left.appendChild(av);
    left.appendChild(info);

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.className = "mini-btn accept";
    acceptBtn.textContent = "Accept";
    acceptBtn.addEventListener("click", () => acceptFriendRequest(reqId, req));

    const declineBtn = document.createElement("button");
    declineBtn.type = "button";
    declineBtn.className = "mini-btn decline";
    declineBtn.textContent = "Decline";
    declineBtn.addEventListener("click", () => removeFriendRequest(reqId));

    actions.appendChild(acceptBtn);
    actions.appendChild(declineBtn);
    card.appendChild(left);
    card.appendChild(actions);
    incomingRequestsList.appendChild(card);
  });

  outgoingRequestsList.replaceChildren();
  outgoingEmpty.classList.toggle("hidden", outgoingRequestsMap.size > 0);
  outgoingRequestsMap.forEach((req, reqId) => {
    const card = document.createElement("div");
    card.className = "friend-card";

    const left = document.createElement("div");
    left.className = "friend-card-left";

    const av = document.createElement("div");
    av.className = "avatar-badge";
    av.textContent = req.toInitials || computeInitials(req.toName);

    const info = document.createElement("div");
    info.className = "friend-card-info";

    const name = document.createElement("div");
    name.className = "friend-card-name";
    name.textContent = req.toName;

    const sub = document.createElement("div");
    sub.className = "friend-card-sub";
    sub.textContent = `@${req.toHandle} · Pending`;

    info.appendChild(name);
    info.appendChild(sub);
    left.appendChild(av);
    left.appendChild(info);

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "mini-btn decline";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => removeFriendRequest(reqId));

    card.appendChild(left);
    card.appendChild(cancelBtn);
    outgoingRequestsList.appendChild(card);
  });

  if (availableUsersLoaded && !panelFind.classList.contains("hidden")) {
    renderAvailableUsers();
  }
}

async function acceptFriendRequest(reqId, req) {
  if (!currentUser || !myProfile) return;
  const roomId = getPairRoomId(req.fromUid, currentUser.uid);
  const roomRef = doc(db, "rooms", roomId);

  try {
    const existingRoom = await getDoc(roomRef);
    const batch = writeBatch(db);

    if (!existingRoom.exists()) {
      batch.set(roomRef, {
        participants: [req.fromUid, currentUser.uid],
        participantProfiles: {
          [req.fromUid]: {
            uid: req.fromUid,
            displayName: req.fromName,
            handle: req.fromHandle,
            initials: req.fromInitials || computeInitials(req.fromName)
          },
          [currentUser.uid]: {
            uid: currentUser.uid,
            displayName: myProfile.displayName,
            handle: myProfile.handle,
            initials: myProfile.initials
          }
        },
        lastMessageText: "",
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp()
      });
    }

    batch.delete(doc(db, "friend_requests", reqId));
    await batch.commit();

    if (sakugaToast && typeof sakugaToast.show === "function") {
      sakugaToast.show(`Friend added: ${req.fromName}!`);
    } else {
      showToast(`Friend added: ${req.fromName}!`);
    }
    sakugaFX.speedLinesFlash("#21c063");
    sakugaFX.lightningArcBurst(window.innerWidth / 2, window.innerHeight / 2, "#25d366");
    switchSidebarTab("chats");
    openRoom(roomId);
  } catch (err) {
    console.error("Accept request failed:", err);
    showToast("Could not accept friend request.", "error");
  }
}

async function removeFriendRequest(reqId) {
  try {
    await deleteDoc(doc(db, "friend_requests", reqId));
  } catch {
    showToast("Could not remove request.", "error");
  }
}

// ============================================================================
// 7. PRIVATE 1-TO-1 ROOMS LIST
// ============================================================================
function subscribeToMyRooms() {
  if (!currentUser) return;
  const q = query(
    collection(db, "rooms"),
    where("participants", "array-contains", currentUser.uid)
  );
  unsubRooms = onSnapshot(q, (snap) => {
    roomsMap.clear();
    snap.forEach((d) => roomsMap.set(d.id, d.data()));
    renderChatsList();
    callManager.syncRoomWatchers(Array.from(roomsMap.keys()));
  });
}

function getPartnerFromRoom(roomData) {
  if (!roomData || !currentUser) return { displayName: "Friend", handle: "friend", initials: "FR" };
  const profiles = roomData.participantProfiles || {};
  const partnerUid = (roomData.participants || []).find((id) => id !== currentUser.uid);
  const base = (partnerUid && profiles[partnerUid]) || {
    uid: partnerUid,
    displayName: "Friend",
    handle: "friend",
    initials: "FR"
  };
  const cached = partnerUid ? userProfilesCache.get(partnerUid) : null;
  if (partnerUid && !cached) {
    ensurePartnerProfileCached(partnerUid);
  }
  return cached ? { ...base, ...cached } : base;
}

function renderChatsList() {
  chatsList.replaceChildren();
  chatsEmpty.classList.toggle("hidden", roomsMap.size > 0);

  const sorted = Array.from(roomsMap.entries()).sort(([, a], [, b]) => {
    const tA = a.lastMessageAt && a.lastMessageAt.toMillis ? a.lastMessageAt.toMillis() : 0;
    const tB = b.lastMessageAt && b.lastMessageAt.toMillis ? b.lastMessageAt.toMillis() : 0;
    return tB - tA;
  });

  const filterText = (chatFilterInput ? chatFilterInput.value : "").trim().toLowerCase();

  sorted.forEach(([roomId, roomData]) => {
    const partner = getPartnerFromRoom(roomData);
    if (
      filterText &&
      !partner.displayName.toLowerCase().includes(filterText) &&
      !partner.handle.toLowerCase().includes(filterText)
    ) {
      return;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `friend-card clickable ${roomId === activeRoomId ? "active" : ""}`;

    const left = document.createElement("div");
    left.className = "friend-card-left";

    const av = document.createElement("div");
    av.className = "avatar-badge";
    setAvatarContent(
      av,
      partner.initials || computeInitials(partner.displayName),
      partner.photoURL
    );

    const info = document.createElement("div");
    info.className = "friend-card-info";

    const top = document.createElement("div");
    top.className = "friend-card-top";

    const name = document.createElement("span");
    name.className = "friend-card-name";
    name.textContent = partner.displayName;

    const time = document.createElement("span");
    time.className = "friend-card-time";
    time.textContent = roomData.lastMessageText ? formatTime(roomData.lastMessageAt) : "New";

    top.appendChild(name);
    top.appendChild(time);

    const sub = document.createElement("div");
    sub.className = "friend-card-sub";
    sub.textContent = roomData.lastMessageText || `@${partner.handle} · Tap to chat`;

    info.appendChild(top);
    info.appendChild(sub);
    left.appendChild(av);
    left.appendChild(info);
    btn.appendChild(left);

    btn.addEventListener("click", () => openRoom(roomId));
    chatsList.appendChild(btn);
  });

  if (availableUsersLoaded && !panelFind.classList.contains("hidden")) {
    renderAvailableUsers();
  }
}

// ============================================================================
// 8. ACTIVE ROOM: PRESENCE, TYPING & MESSAGES
// ============================================================================
async function openRoom(roomId) {
  if (activeRoomId === roomId) {
    socialSidebar.classList.add("mobile-hidden");
    chatStage.classList.remove("mobile-hidden");
    return;
  }

  stopActiveAudioPlayback();
  voiceRecorder.cancel();
  await publishRoomPresence(false, false);
  teardownActiveRoom();

  let roomData = roomsMap.get(roomId);
  if (!roomData) {
    const snap = await getDoc(doc(db, "rooms", roomId));
    if (!snap.exists()) return;
    roomData = snap.data();
    roomsMap.set(roomId, roomData);
  }

  activeRoomId = roomId;
  activePartner = getPartnerFromRoom(roomData);
  renderChatsList();

  setAvatarContent(
    partnerAvatar,
    activePartner.initials || computeInitials(activePartner.displayName),
    activePartner.photoURL
  );
  partnerNameEl.textContent = activePartner.displayName;
  partnerHandleEl.textContent = `@${activePartner.handle}`;

  noChatSelected.classList.add("hidden");
  activeChatWrap.classList.remove("hidden");

  socialSidebar.classList.add("mobile-hidden");
  chatStage.classList.remove("mobile-hidden");

  subscribeToRoomMessages(roomId);
  subscribeToRoomPresence(roomId);
  startRoomPresenceHeartbeat();
}

function teardownActiveRoom() {
  if (unsubMessages) { unsubMessages(); unsubMessages = null; }
  if (unsubPresence) { unsubPresence(); unsubPresence = null; }
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  clearTimeout(typingIdleTimer);
  isLocalTyping = false;
  activeRoomId = null;
  activePartner = null;
  initialSnapshotDone = false;
  isScrolledUp = false;
  unreadWhileScrolled = 0;
  messageCache.clear();
  clearRenderedMessages();
  updateJumpPill();
}

async function publishRoomPresence(online, typing) {
  if (!db || !currentUser || !myProfile || !activeRoomId) return;
  try {
    await setDoc(
      doc(db, "rooms", activeRoomId, "presence", currentUser.uid),
      {
        uid: currentUser.uid,
        displayName: myProfile.displayName,
        online: Boolean(online),
        isTyping: Boolean(typing),
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch {
    // Ignore transient offline state
  }
}

function startRoomPresenceHeartbeat() {
  publishRoomPresence(true, false);
  clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    if (document.visibilityState === "visible" && activeRoomId) {
      publishRoomPresence(true, isLocalTyping);
    }
  }, 25000);
}

function setTypingStatus(typing) {
  if (!currentUser || !activeRoomId || isLocalTyping === typing) return;
  isLocalTyping = typing;
  publishRoomPresence(true, typing);
}

function subscribeToRoomPresence(roomId) {
  unsubPresence = onSnapshot(collection(db, "rooms", roomId, "presence"), (snap) => {
    let partnerOnline = false;
    let partnerTyping = false;
    const pName = activePartner ? activePartner.displayName : "Friend";
    const now = Date.now();

    snap.forEach((docSnap) => {
      if (!currentUser || docSnap.id === currentUser.uid) return;
      const data = docSnap.data();
      const ageMs = now - (data.updatedAtMs || 0);
      if (data.online && ageMs < 65000) partnerOnline = true;
      if (data.isTyping && ageMs < 8000) partnerTyping = true;
    });

    partnerPresenceDot.classList.toggle("online", partnerOnline);
    partnerPresenceDot.classList.toggle("offline", !partnerOnline);

    if (partnerTyping) {
      typingLabel.textContent = `${pName} is typing…`;
      typingPill.classList.remove("hidden");
      syncStatusText.classList.add("hidden");
    } else {
      typingPill.classList.add("hidden");
      syncStatusText.classList.remove("hidden");
      syncStatusText.textContent = partnerOnline
        ? "Online now · Firestore synced"
        : "Firestore synced";
    }
  });
}

document.addEventListener("visibilitychange", () => {
  if (!currentUser || !activeRoomId) return;
  if (document.visibilityState === "visible") {
    publishRoomPresence(true, false);
    markVisibleIncomingAsSeen();
  } else {
    setTypingStatus(false);
    publishRoomPresence(false, false);
  }
});

// ============================================================================
// 9. RENDERING TEXT, PHOTO, VIDEO & VOICE BUBBLES (Zero innerHTML)
// ============================================================================
function clearRenderedMessages() {
  Array.from(messageList.children).forEach((child) => {
    if (child.id !== "empty-state") child.remove();
  });
  emptyState.classList.remove("hidden");
}

function formatTime(ts) {
  if (!ts) return "Now";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDayKey(ts) {
  const d = ts && typeof ts.toDate === "function" ? ts.toDate() : new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function formatDayLabel(ts) {
  const d = ts && typeof ts.toDate === "function" ? ts.toDate() : new Date();
  const now = new Date();
  if (formatDayKey(d) === formatDayKey(now)) return "Today";
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (formatDayKey(d) === formatDayKey(yest)) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function ensureDayDivider(ts, container = messageList) {
  const dayKey = formatDayKey(ts);
  const existing =
    container.querySelector(`[data-day-key="${dayKey}"]`) ||
    messageList.querySelector(`[data-day-key="${dayKey}"]`);
  if (existing) return existing;

  const pill = document.createElement("div");
  pill.className = "day-divider";
  pill.dataset.dayKey = dayKey;
  pill.textContent = formatDayLabel(ts);
  container.appendChild(pill);
  return pill;
}

function cleanupOrphanDayDividers() {
  messageList.querySelectorAll(".day-divider").forEach((div) => {
    const key = div.dataset.dayKey;
    if (!messageList.querySelector(`.msg-row[data-day-key="${key}"]`)) {
      div.remove();
    }
  });
}

// Single-active-audio coordinator for voice notes & shared audio
function stopActiveAudioPlayback() {
  if (!activeAudioPlayback) return;
  activeAudioPlayback.audio.pause();
  activeAudioPlayback.btnEl.replaceChildren(createSvgIcon("play"));
  activeAudioPlayback = null;
}

function buildVoiceOrAudioPlayer(data) {
  const container = document.createElement("div");
  container.className = "voice-player";

  const mainRow = document.createElement("div");
  mainRow.className = "voice-main-row";

  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "voice-play-btn";
  playBtn.title = "Play or pause audio";
  playBtn.setAttribute("aria-label", "Play or pause audio");
  playBtn.appendChild(createSvgIcon("play"));

  const trackCol = document.createElement("div");
  trackCol.className = "voice-track-col";

  const seekTrack = document.createElement("div");
  seekTrack.className = "voice-seek-track";

  const seekFill = document.createElement("div");
  seekFill.className = "voice-seek-fill";
  seekTrack.appendChild(seekFill);

  const subRow = document.createElement("div");
  subRow.className = "voice-sub-row";

  const defaultTimeText = data.durationSec
    ? formatDuration(data.durationSec)
    : data.fileSize
    ? formatBytes(data.fileSize)
    : "0:00";

  const timeLabel = document.createElement("span");
  timeLabel.textContent = defaultTimeText;

  const tools = document.createElement("div");
  tools.className = "voice-tools";

  const speedBtn = document.createElement("button");
  speedBtn.type = "button";
  speedBtn.className = "speed-pill-btn";
  speedBtn.dataset.speed = "1";
  speedBtn.textContent = "1x";
  speedBtn.title = "Cycle playback speed";

  const dlLink = document.createElement("a");
  dlLink.className = "audio-dl-link";
  dlLink.href = data.mediaUrl;
  dlLink.download = data.fileName || "voice_note.webm";
  dlLink.target = "_blank";
  dlLink.rel = "noopener";
  dlLink.title = "Download audio";
  dlLink.appendChild(createSvgIcon("download"));

  tools.appendChild(speedBtn);
  tools.appendChild(dlLink);

  subRow.appendChild(timeLabel);
  subRow.appendChild(tools);

  trackCol.appendChild(seekTrack);
  trackCol.appendChild(subRow);

  mainRow.appendChild(playBtn);
  mainRow.appendChild(trackCol);
  container.appendChild(mainRow);

  let localAudio = null;

  const ensureAudioInstance = () => {
    if (localAudio) return localAudio;
    localAudio = new Audio(data.mediaUrl);
    localAudio.preload = "metadata";

    localAudio.addEventListener("timeupdate", () => {
      if (localAudio.duration && !Number.isNaN(localAudio.duration)) {
        const pct = (localAudio.currentTime / localAudio.duration) * 100;
        seekFill.style.width = `${Math.min(100, pct)}%`;
        timeLabel.textContent = `${formatDuration(localAudio.currentTime)} / ${formatDuration(localAudio.duration)}`;
      }
    });

    localAudio.addEventListener("ended", () => {
      playBtn.replaceChildren(createSvgIcon("play"));
      seekFill.style.width = "0%";
      timeLabel.textContent = localAudio.duration
        ? formatDuration(localAudio.duration)
        : defaultTimeText;
      if (activeAudioPlayback && activeAudioPlayback.audio === localAudio) {
        activeAudioPlayback = null;
      }
    });

    localAudio.addEventListener("pause", () => {
      playBtn.replaceChildren(createSvgIcon("play"));
    });

    return localAudio;
  };

  playBtn.addEventListener("click", () => {
    const audio = ensureAudioInstance();
    audio.playbackRate = Number(speedBtn.dataset.speed || "1");

    if (!audio.paused) {
      audio.pause();
      return;
    }

    if (activeAudioPlayback && activeAudioPlayback.audio !== audio) {
      stopActiveAudioPlayback();
    }

    activeAudioPlayback = { audio, btnEl: playBtn };
    playBtn.replaceChildren(createSvgIcon("pause"));
    audio.play().catch((err) => {
      playBtn.replaceChildren(createSvgIcon("play"));
      showToast(`Audio playback failed: ${err.message}`, "error");
    });
  });

  seekTrack.addEventListener("click", (ev) => {
    const audio = ensureAudioInstance();
    const rect = seekTrack.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    if (audio.duration && !Number.isNaN(audio.duration)) {
      audio.currentTime = ratio * audio.duration;
      seekFill.style.width = `${ratio * 100}%`;
    }
  });

  speedBtn.addEventListener("click", () => {
    const speeds = [1, 1.5, 2];
    const current = Number(speedBtn.dataset.speed || "1");
    const next = speeds[(speeds.indexOf(current) + 1) % speeds.length];
    speedBtn.dataset.speed = String(next);
    speedBtn.textContent = `${next}x`;
    if (localAudio) localAudio.playbackRate = next;
  });

  return container;
}

function buildMessageElement(id, data, hasPendingWrites) {
  const isMine = currentUser && data.senderUid === currentUser.uid;
  const dayKey = formatDayKey(data.createdAt);

  const row = document.createElement("article");
  row.className = `msg-row ${isMine ? "outgoing" : "incoming"}`;
  row.id = `msg-${id}`;
  row.dataset.dayKey = dayKey;

  if (!isMine) {
    const senderLabel = document.createElement("span");
    senderLabel.className = "msg-sender-label";
    senderLabel.textContent = data.senderName || "Friend";
    row.appendChild(senderLabel);
  }

  const lineWrap = document.createElement("div");
  lineWrap.className = "msg-line-wrap";

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble";

  // Stage 3: Live Interactive Poll Bubble (2 to 6 options, zero innerHTML)
  if (data.type === "poll") {
    bubble.appendChild(buildPollCard(id, data));
  } else if (data.type === "image" && data.mediaUrl) {
    const frame = document.createElement("div");
    frame.className = "media-frame";
    const img = document.createElement("img");
    img.src = data.mediaUrl;
    img.alt = data.fileName || "Shared photo";
    img.loading = "lazy";
    img.addEventListener("click", () =>
      openLightbox(data.mediaUrl, "image", data.fileName || "photo.jpg")
    );
    frame.appendChild(img);
    bubble.appendChild(frame);
  } else if (data.type === "video" && data.mediaUrl) {
    const frame = document.createElement("div");
    frame.className = "media-frame";
    const video = document.createElement("video");
    video.src = data.mediaUrl;
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";

    const expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "media-expand-btn";
    expandBtn.title = "Open fullscreen";
    expandBtn.setAttribute("aria-label", "Open video fullscreen");
    expandBtn.appendChild(createSvgIcon("expand"));
    expandBtn.addEventListener("click", () => {
      video.pause();
      openLightbox(data.mediaUrl, "video", data.fileName || "video.mp4");
    });

    frame.appendChild(video);
    frame.appendChild(expandBtn);
    bubble.appendChild(frame);
  } else if (data.type === "audio" && data.mediaUrl) {
    bubble.appendChild(buildVoiceOrAudioPlayer(data));
  }

  if (data.text && data.type !== "poll") {
    const textNode = document.createElement("p");
    textNode.className = "msg-caption";
    textNode.textContent = data.text;
    bubble.appendChild(textNode);
  }

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "msg-delete-btn";
  delBtn.title = "Recall message for both";
  delBtn.setAttribute("aria-label", "Recall message for both");
  delBtn.appendChild(createSvgIcon("trash"));
  delBtn.addEventListener("click", () => openDeleteModal(id, data.storagePath || null));

  lineWrap.appendChild(bubble);
  lineWrap.appendChild(delBtn);
  row.appendChild(lineWrap);

  const meta = document.createElement("div");
  meta.className = "msg-meta";

  const timeSpan = document.createElement("span");
  timeSpan.textContent = hasPendingWrites ? "Sending…" : formatTime(data.createdAt);
  meta.appendChild(timeSpan);

  if (isMine) {
    const seenBy = Array.isArray(data.seenBy) ? data.seenBy : [];
    const seenByPartner = seenBy.some((uid) => uid !== currentUser.uid);

    const receipt = document.createElement("span");
    receipt.className = seenByPartner ? "receipt-tag seen" : "receipt-tag";

    if (!hasPendingWrites) {
      receipt.appendChild(createSvgIcon(seenByPartner ? "double-check" : "check"));
      const word = document.createElement("span");
      word.textContent = seenByPartner ? "Seen" : "Sent";
      receipt.appendChild(word);
    }
    meta.appendChild(receipt);
  }

  row.appendChild(meta);
  return row;
}

function subscribeToRoomMessages(roomId) {
  const msgsRef = collection(db, "rooms", roomId, "messages");
  const msgsQuery = query(msgsRef, orderBy("createdAt", "asc"), limitToLast(100));

  unsubMessages = onSnapshot(
    msgsQuery,
    { includeMetadataChanges: true },
    (snapshot) => {
      railSyncBadge.textContent = snapshot.metadata.fromCache ? "Cached" : "Live";

      if (snapshot.empty) {
        messageCache.clear();
        clearRenderedMessages();
        initialSnapshotDone = true;
        return;
      }

      emptyState.classList.add("hidden");

      if (!initialSnapshotDone) {
        clearRenderedMessages();
        emptyState.classList.add("hidden");
        const frag = document.createDocumentFragment();
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          messageCache.set(docSnap.id, data);
          ensureDayDivider(data.createdAt, frag);
          frag.appendChild(
            buildMessageElement(docSnap.id, data, docSnap.metadata.hasPendingWrites)
          );
        });
        messageList.appendChild(frag);
        initialSnapshotDone = true;
        scrollToBottom(false);
        markVisibleIncomingAsSeen();
        return;
      }

      snapshot.docChanges().forEach((change) => {
        const docId = change.doc.id;
        const data = change.doc.data();
        const pending = change.doc.metadata.hasPendingWrites;

        if (change.type === "added") {
          messageCache.set(docId, data);
          if (!document.getElementById(`msg-${docId}`)) {
            ensureDayDivider(data.createdAt);
            const msgEl = buildMessageElement(docId, data, pending);
            messageList.appendChild(msgEl);

            const isMine = currentUser && data.senderUid === currentUser.uid;
            sakugaFX.messagePopBurst(msgEl, isMine);
            if (isScrolledUp && !isMine) {
              unreadWhileScrolled += 1;
              updateJumpPill();
            } else {
              scrollToBottom(true);
            }
          }
        } else if (change.type === "modified") {
          messageCache.set(docId, data);
          const existing = document.getElementById(`msg-${docId}`);
          if (existing) {
            if (data.type === "poll") {
              existing.replaceWith(buildMessageElement(docId, data, pending));
            } else {
              // Fast in-place receipt & timestamp update without destroying <img>/<video>/<audio>
              existing.classList.toggle("pending", pending);
              const timeEl = existing.querySelector(".msg-time");
              if (timeEl) {
                timeEl.textContent = pending ? "Sending…" : formatTime(data.createdAt);
              }
              const receipt = existing.querySelector(".receipt-tag");
              if (receipt && currentUser && data.senderUid === currentUser.uid) {
                const seenArr = Array.isArray(data.seenBy) ? data.seenBy : [];
                const seenByPartner = seenArr.some((uid) => uid !== currentUser.uid);
                receipt.className = seenByPartner ? "receipt-tag seen" : "receipt-tag";
                receipt.replaceChildren();
                if (!pending) {
                  receipt.appendChild(createSvgIcon(seenByPartner ? "double-check" : "check"));
                  const word = document.createElement("span");
                  word.textContent = seenByPartner ? "Seen" : "Sent";
                  receipt.appendChild(word);
                }
              }
            }
          }
        } else if (change.type === "removed") {
          messageCache.delete(docId);
          const existing = document.getElementById(`msg-${docId}`);
          if (existing) existing.remove();
          cleanupOrphanDayDividers();
          if (messageCache.size === 0) {
            emptyState.classList.remove("hidden");
          }
        }
      });

      markVisibleIncomingAsSeen();
    },
    (err) => {
      railSyncBadge.textContent = "Error";
      console.error("Room messages listener error:", err);
    }
  );
}

async function markVisibleIncomingAsSeen() {
  if (!db || !currentUser || !activeRoomId || document.visibilityState !== "visible") return;
  if (isScrolledUp) return;

  const unseen = [];
  messageCache.forEach((data, id) => {
    if (data.senderUid === currentUser.uid) return;
    const seenBy = Array.isArray(data.seenBy) ? data.seenBy : [];
    if (!seenBy.includes(currentUser.uid)) {
      unseen.push({ id, seenBy });
    }
  });

  if (unseen.length === 0) return;

  try {
    const batch = writeBatch(db);
    unseen.forEach(({ id, seenBy }) => {
      const msgRef = doc(db, "rooms", activeRoomId, "messages", id);
      batch.update(msgRef, {
        seenBy: Array.from(new Set([...seenBy, currentUser.uid])),
        seenAt: serverTimestamp()
      });
    });
    await batch.commit();
  } catch {
    // Deferred if offline
  }
}

// ============================================================================
// 10. STAGE 2: MEDIA PREVIEW, UPLOAD PROGRESS, DRAG/PASTE & LIGHTBOX
// ============================================================================
function showUploadBar(label, pct) {
  uploadBar.classList.remove("hidden");
  uploadStatusLabel.textContent = `${label} ${pct}%`;
  if (sakugaUploadProgress && typeof sakugaUploadProgress.set === "function") {
    sakugaUploadProgress.set(Math.max(0, Math.min(1, pct / 100)));
  }
}

function hideUploadBar() {
  uploadBar.classList.add("hidden");
  if (sakugaUploadProgress && typeof sakugaUploadProgress.reset === "function") {
    sakugaUploadProgress.reset();
  }
  activeUploadHandle = null;
}

uploadCancelBtn.addEventListener("click", () => {
  if (activeUploadHandle) {
    activeUploadHandle.abort();
    hideUploadBar();
    showToast("Upload cancelled.");
  }
});

function openMediaPreview(file) {
  if (!activeRoomId) return;

  const category = detectMediaCategory(file);
  if (!category) {
    showToast("Please select a photo, video, or audio file.", "error");
    return;
  }

  if (file.size > MAX_MEDIA_BYTES) {
    showToast(`File is too large (${formatBytes(file.size)}). Max is 50 MB.`, "error");
    return;
  }

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  pendingMediaFile = file;
  previewObjectUrl = URL.createObjectURL(file);
  mediaPreviewMeta.textContent = `${category.toUpperCase()} · ${formatBytes(file.size)}`;
  mediaPreviewStage.replaceChildren();

  if (category === "image") {
    const img = document.createElement("img");
    img.src = previewObjectUrl;
    img.alt = "Selected photo preview";
    mediaPreviewStage.appendChild(img);
  } else if (category === "video") {
    const video = document.createElement("video");
    video.src = previewObjectUrl;
    video.controls = true;
    video.playsInline = true;
    mediaPreviewStage.appendChild(video);
  } else {
    const audio = document.createElement("audio");
    audio.src = previewObjectUrl;
    audio.controls = true;
    mediaPreviewStage.appendChild(audio);
  }

  mediaCaptionInput.value = messageInput.value.trim();
  mediaPreviewModal.classList.remove("hidden");
  mediaCaptionInput.focus();
}

function closeMediaPreview() {
  pendingMediaFile = null;
  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
  mediaPreviewStage.replaceChildren();
  mediaCaptionInput.value = "";
  mediaPreviewModal.classList.add("hidden");
}

attachMediaBtn.addEventListener("click", () => {
  if (!isSupabaseConfigured()) {
    showToast("Paste your Supabase URL & Anon Key in firebase-config.js first.", "error");
  }
  mediaFileInput.click();
});

mediaFileInput.addEventListener("change", () => {
  const file = mediaFileInput.files && mediaFileInput.files[0];
  mediaFileInput.value = "";
  if (file) openMediaPreview(file);
});

closeMediaPreviewBtn.addEventListener("click", closeMediaPreview);
cancelMediaPreviewBtn.addEventListener("click", closeMediaPreview);
mediaPreviewModal.addEventListener("click", (e) => {
  if (e.target === mediaPreviewModal) closeMediaPreview();
});

mediaCaptionInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    confirmMediaSendBtn.click();
  }
});

confirmMediaSendBtn.addEventListener("click", async () => {
  if (!pendingMediaFile || !activeRoomId || !currentUser || !myProfile) return;
  const rawFile = pendingMediaFile;
  const caption = mediaCaptionInput.value.trim();
  const targetRoomId = activeRoomId;

  closeMediaPreview();
  messageInput.value = "";
  resizeComposer();

  await uploadAndSendMediaMessage(rawFile, caption, targetRoomId, null);
});

async function uploadAndSendMediaMessage(rawFile, caption, targetRoomId, durationSec) {
  const category = detectMediaCategory(rawFile) || "image";
  const labelPrefix =
    durationSec != null
      ? "Uploading voice note…"
      : category === "video"
      ? "Uploading video…"
      : category === "audio"
      ? "Uploading audio…"
      : "Uploading photo…";

  showUploadBar(labelPrefix, 0);

  try {
    const processedFile =
      category === "image" ? await compressImageIfNeeded(rawFile) : rawFile;

    const uploadTask = startMediaUpload(
      processedFile,
      targetRoomId,
      currentUser.uid,
      (pct) => showUploadBar(labelPrefix, pct)
    );
    activeUploadHandle = uploadTask;

    const uploaded = await uploadTask.promise;
    hideUploadBar();

    const msgPayload = {
      type: uploaded.mediaType,
      mediaUrl: uploaded.mediaUrl,
      storagePath: uploaded.storagePath,
      fileName: uploaded.fileName,
      fileSize: uploaded.fileSize,
      senderUid: currentUser.uid,
      senderName: myProfile.displayName,
      seenBy: [currentUser.uid],
      createdAt: serverTimestamp()
    };

    if (caption) {
      msgPayload.text = caption.slice(0, 1000);
    }
    if (durationSec != null) {
      msgPayload.durationSec = durationSec;
    }

    await addDoc(collection(db, "rooms", targetRoomId, "messages"), msgPayload);

    const summaryPrefix =
      durationSec != null
        ? `🎙️ Voice note (${formatDuration(durationSec)})`
        : uploaded.mediaType === "video"
        ? "🎬 Video"
        : uploaded.mediaType === "audio"
        ? "🎵 Audio"
        : "📷 Photo";

    await updateDoc(doc(db, "rooms", targetRoomId), {
      lastMessageText: caption ? `${summaryPrefix}: ${caption}`.slice(0, 120) : summaryPrefix,
      lastMessageAt: serverTimestamp()
    });

    scrollToBottom(true);
  } catch (err) {
    hideUploadBar();
    if (err.message === "UPLOAD_ABORTED") return;
    console.error("Media send error:", err);
    showToast(err.message || "Media upload failed.", "error");
  }
}

// Drag & Drop media onto message list
["dragenter", "dragover"].forEach((evtName) => {
  messageList.addEventListener(evtName, (e) => {
    e.preventDefault();
    if (activeRoomId) messageList.classList.add("drop-active");
  });
});

["dragleave", "drop"].forEach((evtName) => {
  messageList.addEventListener(evtName, (e) => {
    e.preventDefault();
    messageList.classList.remove("drop-active");
  });
});

messageList.addEventListener("drop", (e) => {
  if (!activeRoomId) return;
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) openMediaPreview(file);
});

// Paste screenshot / image from clipboard (Ctrl+V)
window.addEventListener("paste", (e) => {
  if (!activeRoomId || !mediaPreviewModal.classList.contains("hidden")) return;
  const items = (e.clipboardData && e.clipboardData.items) || [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].type.startsWith("image/")) {
      const file = items[i].getAsFile();
      if (file) {
        openMediaPreview(file);
        break;
      }
    }
  }
});

// Fullscreen Lightbox Viewer + Force-Download helper
function openLightbox(url, type, fileName) {
  lightboxFilename.textContent = fileName || "media";
  lightboxDownloadLink.href = url;
  lightboxDownloadLink.setAttribute("download", fileName || "media");
  lightboxStage.replaceChildren();

  if (type === "video") {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    lightboxStage.appendChild(video);
  } else {
    const img = document.createElement("img");
    img.src = url;
    img.alt = fileName || "Fullscreen photo";
    lightboxStage.appendChild(img);
  }

  lightboxModal.classList.remove("hidden");
}

function closeLightbox() {
  lightboxModal.classList.add("hidden");
  lightboxStage.replaceChildren();
}

closeLightboxBtn.addEventListener("click", closeLightbox);
lightboxModal.addEventListener("click", (e) => {
  if (e.target === lightboxModal || e.target === lightboxStage) {
    closeLightbox();
  }
});

lightboxDownloadLink.addEventListener("click", async (e) => {
  const url = lightboxDownloadLink.href;
  const name = lightboxDownloadLink.getAttribute("download") || "download";
  if (!url || url === "#") return;
  e.preventDefault();
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const tempA = document.createElement("a");
    tempA.href = blobUrl;
    tempA.download = name;
    document.body.appendChild(tempA);
    tempA.click();
    tempA.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
  } catch {
    window.open(url, "_blank", "noopener");
  }
});

// ============================================================================
// 11. STAGE 2: VOICE MESSAGE RECORDING (Record, Pause, Discard, Send)
// ============================================================================
const voiceRecorder = new VoiceRecorderController({
  canvas: voiceWaveCanvas,
  onTick: (secs) => {
    voiceTimer.textContent = formatDuration(secs);
  },
  onStateChange: ({ recording, paused }) => {
    composerForm.classList.toggle("hidden", recording);
    voiceRecordBar.classList.toggle("hidden", !recording);
    voiceLiveDot.classList.toggle("paused", paused);
    voicePauseBtn.textContent = paused ? "Resume" : "Pause";
  }
});

recordVoiceBtn.addEventListener("click", async () => {
  if (!activeRoomId) return;
  if (!isSupabaseConfigured()) {
    showToast("Paste your Supabase URL & Anon Key in firebase-config.js first.", "error");
    return;
  }
  stopActiveAudioPlayback();
  try {
    await voiceRecorder.start();
  } catch (err) {
    showToast(err.message || "Microphone access denied.", "error");
  }
});

voicePauseBtn.addEventListener("click", () => {
  voiceRecorder.togglePause();
});

voiceCancelBtn.addEventListener("click", () => {
  voiceRecorder.cancel();
  showToast("Voice note discarded.");
});

voiceSendBtn.addEventListener("click", async () => {
  if (!activeRoomId || !currentUser || !myProfile) return;
  const targetRoomId = activeRoomId;
  try {
    const { file, durationSec } = await voiceRecorder.finish();
    await uploadAndSendMediaMessage(file, "", targetRoomId, durationSec);
  } catch (err) {
    showToast(err.message || "Could not send voice note.", "error");
  }
});

// ============================================================================
// 11.5 STAGE 3: INTERACTIVE POLLS (2 to 6 Options + Live Voting)
// ============================================================================
function buildPollCard(messageId, data) {
  const wrap = document.createElement("div");
  wrap.className = "poll-card";

  const badgeRow = document.createElement("div");
  badgeRow.className = "poll-badge-row";
  const badgeText = document.createElement("span");
  const options = Array.isArray(data.options) ? data.options : [];
  badgeText.textContent = `Poll · ${options.length} options`;
  badgeRow.appendChild(badgeText);
  wrap.appendChild(badgeRow);

  // Optional poll media header
  if (data.mediaUrl) {
    if (data.pollMediaType === "video") {
      const frame = document.createElement("div");
      frame.className = "media-frame";
      const vid = document.createElement("video");
      vid.src = data.mediaUrl;
      vid.controls = true;
      vid.playsInline = true;
      vid.preload = "metadata";
      frame.appendChild(vid);
      wrap.appendChild(frame);
    } else if (data.pollMediaType === "audio") {
      wrap.appendChild(buildVoiceOrAudioPlayer(data));
    } else {
      const frame = document.createElement("div");
      frame.className = "media-frame";
      const img = document.createElement("img");
      img.src = data.mediaUrl;
      img.alt = "Poll attachment";
      img.loading = "lazy";
      img.addEventListener("click", () =>
        openLightbox(data.mediaUrl, "image", data.fileName || "poll_image.jpg")
      );
      frame.appendChild(img);
      wrap.appendChild(frame);
    }
  }

  const questionEl = document.createElement("h4");
  questionEl.className = "poll-question";
  questionEl.textContent = data.question || "Poll";
  wrap.appendChild(questionEl);

  const votesMap = data.votes && typeof data.votes === "object" ? data.votes : {};
  const voteEntries = Object.entries(votesMap);
  const totalVotes = voteEntries.length;
  const myVote = currentUser ? votesMap[currentUser.uid] : undefined;

  const stack = document.createElement("div");
  stack.className = "poll-options-stack";

  options.forEach((optText, idx) => {
    const votersForOpt = voteEntries
      .filter(([, chosenIdx]) => chosenIdx === idx)
      .map(([uid]) => uid);
    const count = votersForOpt.length;
    const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
    const isMyChoice = myVote === idx;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `poll-vote-btn ${isMyChoice ? "voted-mine" : ""}`;
    btn.addEventListener("click", () => castPollVote(messageId, idx, myVote));

    const fill = document.createElement("div");
    fill.className = "poll-vote-fill";
    fill.style.width = `${pct}%`;

    const content = document.createElement("div");
    content.className = "poll-vote-content";

    const left = document.createElement("div");
    left.className = "poll-vote-left";

    const dot = document.createElement("span");
    dot.className = "poll-check-dot";
    if (isMyChoice) {
      dot.appendChild(createSvgIcon("check"));
    } else {
      dot.textContent = String(idx + 1);
    }

    const label = document.createElement("span");
    label.className = "poll-opt-label";
    label.textContent = String(optText);

    left.appendChild(dot);
    left.appendChild(label);

    const right = document.createElement("div");
    right.className = "poll-vote-right";

    votersForOpt.forEach((voterUid) => {
      const chip = document.createElement("span");
      chip.className = "poll-voter-chip";
      if (currentUser && voterUid === currentUser.uid) {
        chip.textContent = (myProfile && myProfile.initials) || "ME";
      } else {
        chip.textContent = (activePartner && activePartner.initials) || "FR";
      }
      right.appendChild(chip);
    });

    const stat = document.createElement("span");
    stat.textContent = `${pct}% (${count})`;
    right.appendChild(stat);

    content.appendChild(left);
    content.appendChild(right);

    btn.appendChild(fill);
    btn.appendChild(content);
    stack.appendChild(btn);
  });

  wrap.appendChild(stack);

  const footer = document.createElement("div");
  footer.className = "poll-footer";
  const totalSpan = document.createElement("span");
  totalSpan.textContent = `${totalVotes} ${totalVotes === 1 ? "vote" : "votes"}`;
  const hintSpan = document.createElement("span");
  hintSpan.textContent = myVote !== undefined ? "Tap to switch vote" : "Tap an option to vote";

  footer.appendChild(totalSpan);
  footer.appendChild(hintSpan);
  wrap.appendChild(footer);

  return wrap;
}

async function castPollVote(messageId, optionIndex, currentVoteIndex) {
  if (!db || !currentUser || !activeRoomId) return;
  if (currentVoteIndex === optionIndex) return;

  try {
    const msgRef = doc(db, "rooms", activeRoomId, "messages", messageId);
    await updateDoc(msgRef, {
      [`votes.${currentUser.uid}`]: Math.floor(optionIndex)
    });
  } catch (err) {
    console.error("Poll vote error:", err);
    showToast("Could not record vote.", "error");
  }
}

function renumberPollEditorRows() {
  const rows = pollOptionsList.querySelectorAll(".poll-editor-row");
  rows.forEach((row, idx) => {
    const badge = row.querySelector(".poll-opt-index");
    const input = row.querySelector("input");
    if (badge) badge.textContent = String(idx + 1);
    if (input) input.placeholder = `Option ${idx + 1}`;
  });
  pollOptionCount.textContent = `${rows.length}/6`;
  pollAddOptionBtn.disabled = rows.length >= 6;
}

function createPollOptionRow(indexNumber, removable) {
  const row = document.createElement("div");
  row.className = "poll-editor-row";

  const idxBadge = document.createElement("span");
  idxBadge.className = "poll-opt-index";
  idxBadge.textContent = String(indexNumber);

  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 120;
  input.required = true;
  input.placeholder = `Option ${indexNumber}`;

  row.appendChild(idxBadge);
  row.appendChild(input);

  if (removable) {
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "poll-remove-opt-btn";
    removeBtn.title = "Remove option";
    removeBtn.setAttribute("aria-label", "Remove option");
    removeBtn.appendChild(createSvgIcon("close"));
    removeBtn.addEventListener("click", () => {
      row.remove();
      renumberPollEditorRows();
    });
    row.appendChild(removeBtn);
  }

  return row;
}

function resetPollEditor() {
  pollForm.reset();
  pendingPollMediaFile = null;
  pollMediaInput.value = "";
  pollMediaLabel.textContent = "Attach photo, video, or audio";
  pollMediaClearBtn.classList.add("hidden");
  pollOptionsList.replaceChildren(
    createPollOptionRow(1, false),
    createPollOptionRow(2, false)
  );
  renumberPollEditorRows();
}

function openPollModal() {
  if (!activeRoomId) return;
  resetPollEditor();
  pollModal.classList.remove("hidden");
  pollQuestionInput.focus();
}

function closePollModal() {
  pollModal.classList.add("hidden");
  pendingPollMediaFile = null;
}

openPollBtn.addEventListener("click", openPollModal);
closePollModalBtn.addEventListener("click", closePollModal);
cancelPollBtn.addEventListener("click", closePollModal);
pollModal.addEventListener("click", (e) => {
  if (e.target === pollModal) closePollModal();
});

pollAddOptionBtn.addEventListener("click", () => {
  const currentCount = pollOptionsList.querySelectorAll(".poll-editor-row").length;
  if (currentCount >= 6) return;
  const newRow = createPollOptionRow(currentCount + 1, true);
  pollOptionsList.appendChild(newRow);
  renumberPollEditorRows();
  const newInp = newRow.querySelector("input");
  if (newInp) newInp.focus();
});

pollMediaBtn.addEventListener("click", () => {
  if (!isSupabaseConfigured()) {
    showToast("Paste your Supabase URL & Anon Key in firebase-config.js first.", "error");
    return;
  }
  pollMediaInput.click();
});

pollMediaInput.addEventListener("change", () => {
  const file = pollMediaInput.files && pollMediaInput.files[0];
  if (!file) return;
  if (!detectMediaCategory(file)) {
    showToast("Unsupported media file.", "error");
    return;
  }
  if (file.size > MAX_MEDIA_BYTES) {
    showToast("File exceeds 50 MB limit.", "error");
    return;
  }
  pendingPollMediaFile = file;
  const shortName = file.name.length > 26 ? `${file.name.slice(0, 24)}…` : file.name;
  pollMediaLabel.textContent = `${shortName} (${formatBytes(file.size)})`;
  pollMediaClearBtn.classList.remove("hidden");
});

pollMediaClearBtn.addEventListener("click", () => {
  pendingPollMediaFile = null;
  pollMediaInput.value = "";
  pollMediaLabel.textContent = "Attach photo, video, or audio";
  pollMediaClearBtn.classList.add("hidden");
});

pollForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db || !currentUser || !myProfile || !activeRoomId) return;

  const question = pollQuestionInput.value.trim();
  if (!question) {
    showToast("Please enter a poll question.", "error");
    return;
  }

  const options = [];
  pollOptionsList.querySelectorAll("input").forEach((inp) => {
    const val = inp.value.trim();
    if (val) options.push(val);
  });

  if (options.length < 2 || options.length > 6) {
    showToast("Please provide between 2 and 6 non-empty options.", "error");
    return;
  }

  const targetRoomId = activeRoomId;
  const mediaFile = pendingPollMediaFile;
  submitPollBtn.disabled = true;
  closePollModal();

  try {
    let mediaFields = {};
    if (mediaFile) {
      const cat = detectMediaCategory(mediaFile);
      const readyFile = cat === "image" ? await compressImageIfNeeded(mediaFile) : mediaFile;
      showUploadBar("Uploading poll media…", 0);
      const task = startMediaUpload(readyFile, targetRoomId, currentUser.uid, (pct) =>
        showUploadBar("Uploading poll media…", pct)
      );
      activeUploadHandle = task;
      const uploaded = await task.promise;
      hideUploadBar();
      mediaFields = {
        mediaUrl: uploaded.mediaUrl,
        storagePath: uploaded.storagePath,
        pollMediaType: uploaded.mediaType,
        fileName: uploaded.fileName
      };
    }

    await addDoc(collection(db, "rooms", targetRoomId, "messages"), {
      type: "poll",
      question,
      options,
      votes: {},
      ...mediaFields,
      senderUid: currentUser.uid,
      senderName: myProfile.displayName,
      seenBy: [currentUser.uid],
      createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "rooms", targetRoomId), {
      lastMessageText: `📊 Poll: ${question}`.slice(0, 120),
      lastMessageAt: serverTimestamp()
    });

    scrollToBottom(true);
  } catch (err) {
    hideUploadBar();
    if (err.message !== "UPLOAD_ABORTED") {
      console.error("Poll launch failed:", err);
      showToast(err.message || "Could not launch poll.", "error");
    }
  } finally {
    submitPollBtn.disabled = false;
  }
});

// ============================================================================
// 11.8 STAGE 4: WEBRTC 1-TO-1 AUDIO & VIDEO CALLING INTEGRATION
// ============================================================================
const callManager = new WebRTCCallManager({
  db,
  getCurrentUser: () => currentUser,
  getMyProfile: () => myProfile,
  onOpenRoom: (rId) => openRoom(rId),
  showToast
});

let lastCallTapMs = 0;
function triggerRoomCall(kind) {
  if (!activeRoomId || !activePartner) return;
  const now = Date.now();
  if (now - lastCallTapMs < 1500) return;
  lastCallTapMs = now;
  stopActiveAudioPlayback();
  voiceRecorder.cancel();
  callManager.startCall(activeRoomId, activePartner, kind);
}

startAudioCallBtn.addEventListener("click", () => triggerRoomCall("audio"));
startVideoCallBtn.addEventListener("click", () => triggerRoomCall("video"));

// Stage 5: Watch Together (YouTube Sync, Screen Share + Audio, Local Video)
const watchTogether = new WatchTogetherController({
  db,
  callManager,
  getCurrentUser: () => currentUser,
  getActiveContext: () => ({ roomId: activeRoomId, partner: activePartner }),
  showToast
});

// ============================================================================
// 12. SCROLL, TEXT COMPOSER & DELETE FOR BOTH (Dual Cleanup)
// ============================================================================
function scrollToBottom(smooth = true) {
  messageList.scrollTo({
    top: messageList.scrollHeight,
    behavior: smooth ? "smooth" : "auto"
  });
  isScrolledUp = false;
  unreadWhileScrolled = 0;
  updateJumpPill();
}

function updateJumpPill() {
  if (!isScrolledUp) {
    jumpLatestBtn.classList.add("hidden");
    unreadBadge.classList.add("hidden");
    return;
  }
  jumpLatestBtn.classList.remove("hidden");
  if (unreadWhileScrolled > 0) {
    jumpLatestLabel.textContent = "New messages";
    unreadBadge.textContent = String(unreadWhileScrolled);
    unreadBadge.classList.remove("hidden");
  } else {
    jumpLatestLabel.textContent = "Jump to latest";
    unreadBadge.classList.add("hidden");
  }
}

let scrollRafPending = false;
messageList.addEventListener(
  "scroll",
  () => {
    if (scrollRafPending) return;
    scrollRafPending = true;
    requestAnimationFrame(() => {
      scrollRafPending = false;
      const gap = messageList.scrollHeight - messageList.scrollTop - messageList.clientHeight;
      const wasUp = isScrolledUp;
      isScrolledUp = gap > 120;
      if (!isScrolledUp && wasUp) {
        unreadWhileScrolled = 0;
        markVisibleIncomingAsSeen();
      }
      updateJumpPill();
    });
  },
  { passive: true }
);

jumpLatestBtn.addEventListener("click", () => {
  scrollToBottom(true);
  markVisibleIncomingAsSeen();
});

let isMultilineComposer = false;
function resizeComposer() {
  const val = messageInput.value;
  const len = val.length;
  if (!isMultilineComposer && len < 42 && !val.includes("\n")) {
    if (len === 0) messageInput.style.height = "";
    charCounter.classList.add("hidden");
    return;
  }
  messageInput.style.height = "auto";
  const nextH = Math.min(messageInput.scrollHeight, 132);
  messageInput.style.height = `${nextH}px`;
  isMultilineComposer = nextH > 48 || val.includes("\n");
  if (len >= 1600) {
    charCounter.textContent = `${len}/2000`;
    charCounter.classList.remove("hidden");
  } else {
    charCounter.classList.add("hidden");
  }
}

messageInput.addEventListener("input", () => {
  resizeComposer();
  if (messageInput.value.trim().length > 0) {
    setTypingStatus(true);
    clearTimeout(typingIdleTimer);
    typingIdleTimer = setTimeout(() => setTypingStatus(false), 2400);
  } else {
    setTypingStatus(false);
  }
});

const composerInputWrap = document.getElementById("composer-input-wrap");
if (composerInputWrap) {
  composerInputWrap.addEventListener("click", (e) => {
    if (e.target !== messageInput) {
      messageInput.focus();
    }
  });
}

// Keep mobile virtual keyboard open & prevent layout-shift click loss when tapping Send
sendBtn.addEventListener("mousedown", (e) => e.preventDefault());

// Sync exact visible height above mobile virtual keyboard (iOS Safari, Android Chrome & Standalone PWA)
function syncVisualViewportHeight() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  if (h > 120) {
    document.documentElement.style.setProperty("--app-height", `${Math.round(h)}px`);
  }
  if (vv && vv.offsetTop > 0 && document.activeElement === messageInput) {
    window.scrollTo(0, 0);
  }
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", () => {
    syncVisualViewportHeight();
    if (document.activeElement === messageInput && !isScrolledUp) {
      scrollToBottom(false);
    }
  });
  window.visualViewport.addEventListener("scroll", syncVisualViewportHeight);
  syncVisualViewportHeight();
} else {
  window.addEventListener("resize", syncVisualViewportHeight, { passive: true });
}

messageInput.addEventListener("focus", () => {
  setTimeout(() => {
    syncVisualViewportHeight();
    if (!isScrolledUp) scrollToBottom(false);
  }, 120);
});

messageInput.addEventListener("blur", () => setTypingStatus(false));

messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    composerForm.requestSubmit();
  }
});

composerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db || !currentUser || !myProfile || !activeRoomId) return;

  const text = messageInput.value.trim();
  if (!text) return;

  const targetRoomId = activeRoomId;
  messageInput.value = "";
  resizeComposer();
  setTypingStatus(false);
  messageInput.focus();

  sendBtn.disabled = true;
  try {
    await addDoc(collection(db, "rooms", targetRoomId, "messages"), {
      type: "text",
      text,
      senderUid: currentUser.uid,
      senderName: myProfile.displayName,
      seenBy: [currentUser.uid],
      createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "rooms", targetRoomId), {
      lastMessageText: text.slice(0, 120),
      lastMessageAt: serverTimestamp()
    });

    if (typeof sendBtn.done === "function") sendBtn.done(0.75);
    scrollToBottom(true);
  } catch (err) {
    console.error("Send failed:", err);
    showToast("Message could not be sent.", "error");
  } finally {
    sendBtn.disabled = false;
  }
});

document.querySelectorAll(".reaction-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const emoji = btn.dataset.emoji || "";
    if (!mediaPreviewModal.classList.contains("hidden")) {
      mediaCaptionInput.value += emoji;
      mediaCaptionInput.focus();
    } else {
      messageInput.value += emoji;
      resizeComposer();
      messageInput.focus();
      setTypingStatus(true);
    }
  });
});

document.querySelectorAll(".starter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const prompt = chip.dataset.prompt || "";
    if (prompt.toLowerCase().includes("photo")) {
      attachMediaBtn.click();
    } else {
      messageInput.value = prompt;
      resizeComposer();
      messageInput.focus();
      setTypingStatus(true);
    }
  });
});

function openDeleteModal(messageId, storagePath) {
  pendingDeleteTarget = { id: messageId, storagePath };
  deleteModal.classList.remove("hidden");
  confirmDeleteBtn.focus();
}

function closeDeleteModal() {
  pendingDeleteTarget = null;
  deleteModal.classList.add("hidden");
}

cancelDeleteBtn.addEventListener("click", closeDeleteModal);
deleteModal.addEventListener("click", (e) => {
  if (e.target === deleteModal) closeDeleteModal();
});

confirmDeleteBtn.addEventListener("click", async () => {
  if (!db || !activeRoomId || !pendingDeleteTarget) return;
  const roomId = activeRoomId;
  const { id, storagePath } = pendingDeleteTarget;
  closeDeleteModal();

  try {
    await deleteDoc(doc(db, "rooms", roomId, "messages", id));
    if (storagePath) {
      await deleteMediaFromStorage(storagePath);
    }
    showToast("Message removed for both of you.");
  } catch (err) {
    console.error("Delete failed:", err);
    showToast("Could not remove message.", "error");
  }
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!lightboxModal.classList.contains("hidden")) closeLightbox();
    else if (!mediaPreviewModal.classList.contains("hidden")) closeMediaPreview();
    else if (!pollModal.classList.contains("hidden")) closePollModal();
    else if (watchTogether && !watchTogether.modal.classList.contains("hidden")) watchTogether.closeModal();
    else if (!deleteModal.classList.contains("hidden")) closeDeleteModal();
  }
});

if ("serviceWorker" in navigator) {
  let refreshingSw = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshingSw) return;
    refreshingSw = true;
    window.location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  });
}

let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (installAppBtn) installAppBtn.classList.remove("hidden");
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  if (installAppBtn) installAppBtn.classList.add("hidden");
  showToast("Bolo Web App installed!");
});

if (installAppBtn) {
  installAppBtn.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice.catch(() => ({ outcome: "dismissed" }));
    if (outcome === "accepted") {
      installAppBtn.classList.add("hidden");
    }
    deferredInstallPrompt = null;
  });
}
