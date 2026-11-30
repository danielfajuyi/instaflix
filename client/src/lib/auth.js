import { api } from "./api";

// ── Email / password ──────────────────────────────────────────────────────────

export const signUp = async (email, password) => {
  const { data } = await api.post("/auth/register", { email, password });
  if (data.token) localStorage.setItem("token", data.token);
  return data;
};

export const signIn = async (email, password) => {
  const { data } = await api.post("/auth/login", { email, password });
  if (data.token) localStorage.setItem("token", data.token);
  return data;
};

// ── Google OAuth (backend-controlled) ────────────────────────────────────────
// The backend builds the Google consent URL server-side using credentials from
// Google Cloud Console. No Firebase or client-side OAuth needed.
export const signInWithGoogle = () => {
  window.location.href = "/api/auth/google";
};

// ── Sign out ──────────────────────────────────────────────────────────────────
export const signOut = () => {
  localStorage.removeItem("token");
};

// ── Get current user ──────────────────────────────────────────────────────────
export const getCurrentUser = async () => {
  try {
    const token = localStorage.getItem("token");
    if (!token) return null;
    const { data } = await api.get("/auth/me");
    if (!data || typeof data !== "object" || !data.id) {
      return null;
    }
    return data;
  } catch (err) {
    console.error("getCurrentUser failed:", err);
    localStorage.removeItem("token");
    return null;
  }
};
