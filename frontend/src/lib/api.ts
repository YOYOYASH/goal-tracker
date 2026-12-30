import type { TokenResponse } from "../types/spark";

const ACCESS_KEY = "spark_access_token";
const REFRESH_KEY = "spark_refresh_token";
const RENDER_PROD_API = "https://goal-tracker-5qvy.onrender.com/api";

export function isVercelHostname(hostname?: string): boolean {
  return Boolean(
    hostname &&
      (hostname === "goal-tracker-xi-eight.vercel.app" || hostname.endsWith(".vercel.app"))
  );
}

export function resolveApiBase(configured?: string, hostname?: string): string {
  const trimmed = configured?.trim();
  if (trimmed) {
    if (isVercelHostname(hostname) && trimmed.startsWith("/")) {
      return RENDER_PROD_API;
    }
    return trimmed.replace(/\/+$/, "");
  }
  if (isVercelHostname(hostname)) {
    return RENDER_PROD_API;
  }
  return "/api";
}

export function getApiBase(): string {
  const hostname = typeof window !== "undefined" ? window.location.hostname : undefined;
  return resolveApiBase(import.meta.env?.VITE_API_BASE, hostname);
}

export function resolveWsBase(
  apiBase: string,
  location?: { hostname?: string; host?: string; protocol?: string }
): string {
  if (apiBase.startsWith("https://")) {
    return "wss://" + apiBase.slice("https://".length);
  }
  if (apiBase.startsWith("http://")) {
    return "ws://" + apiBase.slice("http://".length);
  }
  if (location) {
    if (isVercelHostname(location.hostname)) {
      return "wss://goal-tracker-5qvy.onrender.com/api";
    }
    if (location.host) {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      return `${proto}://${location.host}${apiBase}`;
    }
  }
  return "ws://localhost:8000/api";
}

export function getWsBase(): string {
  const apiBase = getApiBase();
  const loc =
    typeof window !== "undefined"
      ? {
          hostname: window.location.hostname,
          host: window.location.host,
          protocol: window.location.protocol,
        }
      : undefined;
  return resolveWsBase(apiBase, loc);
}

const API_BASE = getApiBase();

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setAuthTokens(access: string, refresh: string): void {
  localStorage.setItem(ACCESS_KEY, access);
  localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearAuthTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        if (!res.ok) {
          clearAuthTokens();
          return null;
        }
        const data: TokenResponse = await res.json();
        setAuthTokens(data.access_token, data.refresh_token);
        return data.access_token;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders || {});

  if (!headers.has("Content-Type") && rest.body && typeof rest.body === "string") {
    headers.set("Content-Type", "application/json");
  }

  if (!skipAuth) {
    const token = getAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let res = await fetch(`${API_BASE}${path}`, { ...rest, headers });

  if (res.status === 401 && !skipAuth) {
    const newToken = await tryRefreshAccessToken();
    if (newToken) {
      headers.set("Authorization", `Bearer ${newToken}`);
      res = await fetch(`${API_BASE}${path}`, { ...rest, headers });
    }
  }

  if (!res.ok) {
    let detail: unknown = undefined;
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      detail = errBody?.detail ?? errBody;
      if (typeof errBody?.detail === "string") {
        message = errBody.detail;
      } else if (errBody?.detail?.message) {
        message = errBody.detail.message;
      }
    } catch {
      // ignore non-json errors
    }
    throw new ApiError(res.status, message, detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

export async function apiDownload(path: string, filename: string): Promise<void> {
  const token = getAccessToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new ApiError(res.status, "Export download failed");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
