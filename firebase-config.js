// ============================================================================
// firebase-config.js — Tether Configuration
// ============================================================================

// 1. YOUR FIREBASE WEB APP CONFIG (Auth + Firestore)
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBkO2FatPnpWbM_02fX4FoFcy75lAx29hs",
  authDomain: "project-578505d3-be5d-4cc3-9d5.firebaseapp.com",
  projectId: "project-578505d3-be5d-4cc3-9d5",
  storageBucket: "project-578505d3-be5d-4cc3-9d5.firebasestorage.app",
  messagingSenderId: "849998790242",
  appId: "1:849998790242:web:c842e3e857b1cf6cb3db3b",
  measurementId: "G-KXTWDSL8FL"
};

// 2. PASTE YOUR SUPABASE STORAGE CONFIG HERE (Stage 2: Photos, Videos & Voice)
//    Supabase Dashboard -> Project Settings -> API -> Project URL & anon public key
//    Supabase Dashboard -> Storage -> New bucket -> Name: "tether-media" (Public ON)
export const SUPABASE_CONFIG = {
  url: "https://goarioxfnqskfdrhvsxm.supabase.co",
  anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdvYXJpb3hmbnFza2Zkcmh2c3htIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzA2MTgsImV4cCI6MjExMTgwNjYxOH0.nb89sJxR02ridMM5ysD7VLbhtWDuPhOxMZknJEYdcdE",
  bucketName: "tether-media"                                                                                                                            
};

// 3. WEBRTC STUN + OPTIONAL TURN SERVERS (Used starting in Stage 4 for Calls)
export const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
  // Optional TURN server for strict mobile / carrier NAT networks (Stage 4):
  // {
  //   urls: "turn:YOUR_TURN_HOST:3478",
  //   username: "YOUR_TURN_USERNAME",
  //   credential: "YOUR_TURN_PASSWORD"
  // }
];
