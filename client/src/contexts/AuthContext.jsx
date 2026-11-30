import React, { createContext, useContext, useEffect, useState } from "react";
import { getCurrentUser } from "../lib/auth";

const AuthContext = createContext({});

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};

// Map backend error codes to human-readable messages
const googleErrorMessages = {
  no_code: "Google sign-in was cancelled.",
  no_email: "Google did not share your email. Please allow email access.",
  link_failed: "Failed to link Google to your existing account.",
  create_failed: "Failed to create your account. Please try again.",
  access_denied: "Google sign-in was denied.",
  google_auth_failed: "Google sign-in failed. Please try again.",
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null); // Surface Google OAuth errors to the UI

  useEffect(() => {
    const initAuth = async () => {
      const params = new URLSearchParams(window.location.search);

      // ── Handle Google OAuth callback ─────────────────────────────────────
      const tokenFromUrl = params.get("token");
      const errorFromUrl = params.get("auth_error");

      // Always clean up URL params
      if (tokenFromUrl || errorFromUrl) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname,
        );
      }

      if (errorFromUrl) {
        const msg =
          googleErrorMessages[errorFromUrl] ||
          `Sign-in error: ${decodeURIComponent(errorFromUrl)}`;
        setAuthError(msg);
        setLoading(false);
        return;
      }

      if (tokenFromUrl) {
        localStorage.setItem("token", tokenFromUrl);
      }

      // ── Load user from stored token ───────────────────────────────────────
      const token = localStorage.getItem("token");
      if (token) {
        try {
          const userData = await getCurrentUser();
          if (userData) {
            setUser(userData);
          } else {
            localStorage.removeItem("token");
          }
        } catch (err) {
          console.error("Failed to load user:", err);
          localStorage.removeItem("token");
        }
      }

      setLoading(false);
    };

    initAuth();
  }, []);

  const value = {
    user,
    loading,
    authError,
    clearAuthError: () => setAuthError(null),

    // Re-fetch user from the backend (e.g. after avatar upload)
    refreshUser: async () => {
      const { getCurrentUser } = await import("../lib/auth");
      const userData = await getCurrentUser();
      if (userData) setUser(userData);
      return userData;
    },

    signUp: async (email, password) => {
      const { signUp } = await import("../lib/auth");
      const data = await signUp(email, password);
      const { getCurrentUser } = await import("../lib/auth");
      const userData = await getCurrentUser();
      setUser(userData);
      return data;
    },

    signIn: async (email, password) => {
      const { signIn } = await import("../lib/auth");
      const data = await signIn(email, password);
      const { getCurrentUser } = await import("../lib/auth");
      const userData = await getCurrentUser();
      setUser(userData);
      return data;
    },

    // Redirects to backend → Google → back to this app
    signInWithGoogle: async () => {
      const { signInWithGoogle } = await import("../lib/auth");
      signInWithGoogle();
    },

    signOut: async () => {
      const { signOut } = await import("../lib/auth");
      signOut();
      setUser(null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
