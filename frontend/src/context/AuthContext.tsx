import React, { createContext, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch, clearAuthTokens, getAccessToken, setAuthTokens } from "../lib/api";
import { flushOfflineQueue } from "../lib/offlineQueue";
import { getMondayOfWeek } from "../lib/time";
import type { Season, TokenResponse, User } from "../types/spark";

const TOUR_PENDING_PREFIX = "spark_tour_pending_";

export function markTourPendingForUser(userId: string): void {
  localStorage.setItem(`${TOUR_PENDING_PREFIX}${userId}`, "1");
}

export function isTourPendingForUser(userId: string): boolean {
  return localStorage.getItem(`${TOUR_PENDING_PREFIX}${userId}`) === "1";
}

export function clearTourPendingForUser(userId: string): void {
  localStorage.removeItem(`${TOUR_PENDING_PREFIX}${userId}`);
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName: string) => Promise<void>;
  loginDemo: () => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const detectTimezone = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  };

  const refreshUser = async () => {
    const token = getAccessToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<User>("/auth/me");
      setUser(me);
      await flushOfflineQueue();
    } catch {
      clearAuthTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshUser();
    const onOnline = () => {
      void flushOfflineQueue();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<TokenResponse>("/auth/login", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({ email, password }),
    });
    qc.clear();
    setAuthTokens(res.access_token, res.refresh_token);
    setUser(res.user);
  };

  const register = async (email: string, password: string, fullName: string) => {
    const res = await apiFetch<TokenResponse>("/auth/register", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({
        email,
        password,
        full_name: fullName,
        timezone: detectTimezone(),
      }),
    });
    qc.clear();
    setAuthTokens(res.access_token, res.refresh_token);

    // Seed starter 12-week Season so first-time users immediately see the 3-pane workspace during tour
    const mon = getMondayOfWeek(new Date());
    const startStr = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(mon.getDate()).padStart(2, "0")}`;
    try {
      await apiFetch<Season>("/seasons", {
        method: "POST",
        body: JSON.stringify({
          title: "Season 1 — 12-Week Sprint",
          start_date: startStr,
          is_active: true,
        }),
      });
    } catch {
      // ignore if user creates season manually
    }

    markTourPendingForUser(res.user.id);
    setUser(res.user);
  };

  const loginDemo = async () => {
    const res = await apiFetch<TokenResponse>("/auth/demo", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({ timezone: detectTimezone() }),
    });
    qc.clear();
    setAuthTokens(res.access_token, res.refresh_token);
    setUser(res.user);
  };

  const logout = () => {
    clearAuthTokens();
    qc.clear();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, login, register, loginDemo, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
