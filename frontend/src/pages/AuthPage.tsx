import React, { useState } from "react";
import { SparkLogo } from "../components/SparkLogo";
import { ThemeToggle } from "../components/ThemeToggle";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";

export function AuthPage() {
  const { login, register, loginDemo } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(email, password, fullName);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to authenticate. Check your details.");
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setBusy(true);
    try {
      await loginDemo();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to initialize demo workspace.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-spark-canvas flex flex-col lg:flex-row relative">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      {/* Left architectural studio panel */}
      <div className="lg:w-[54%] bg-spark-rail studio-grid-bg border-b lg:border-b-0 lg:border-r border-spark-border p-8 lg:p-16 flex flex-col justify-between">
        <div className="flex items-center gap-2.5">
          <SparkLogo className="h-7 w-7" />
          <span className="font-display text-base font-bold tracking-tight text-spark-ink">
            SPARK
          </span>
        </div>

        <div className="max-w-lg my-10 lg:my-0 space-y-6">
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-spark-ink leading-[1.15]">
            Turn 12-week goals into scheduled calendar reality.
          </h1>
          <p className="text-sm sm:text-base text-spark-muted leading-relaxed">
            Pin 3 to 5 approach-framed goals beside your daily schedule, attach WOOP fallback
            plans for low-energy days, and hold an 80% consistency rhythm without streak guilt.
          </p>

          {/* Compact tactile calendar preview specimen */}
          <div className="rounded-lg border border-spark-border bg-spark-canvas p-4 space-y-2.5 shadow-sm">
            <div className="flex items-center justify-between text-xs text-spark-muted border-b border-spark-border pb-2">
              <span className="font-medium text-spark-ink">Week 4 of 12</span>
              <span>87% consistency</span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div
                className="rounded-md px-2.5 py-1.5 border-l-[3px] flex items-center justify-between"
                style={{ borderLeftColor: "#2563EB", backgroundColor: "rgba(37,99,235,0.09)" }}
              >
                <span className="font-medium text-spark-ink">08:30 — Core Architecture Sprint</span>
                <span className="text-[11px] text-spark-muted">High</span>
              </div>
              <div
                className="rounded-md px-2.5 py-1.5 border-l-[3px] flex items-center justify-between"
                style={{ borderLeftColor: "#0F766E", backgroundColor: "rgba(15,118,110,0.09)" }}
              >
                <span className="font-medium text-spark-ink">10:30 — 15m WOOP Fallback Outline</span>
                <span className="text-[11px] text-spark-muted">Recovered</span>
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs text-spark-muted">
          Two-way Google Calendar sync · Encrypted credentials · Open JSON & CSV export
        </p>
      </div>

      {/* Right auth column */}
      <div className="lg:w-[46%] flex items-center justify-center p-8 lg:p-16">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-spark-ink">
              {mode === "login" ? "Sign in" : "Create account"}
            </h2>
            <p className="text-xs text-spark-muted">
              {mode === "login"
                ? "Continue your active 12-week Season or inspect the Week 4 demo."
                : "Starts with Season 1 and an interactive workspace tour."}
            </p>
          </div>

          <button
            type="button"
            onClick={handleDemo}
            disabled={busy}
            className="w-full py-2.5 px-4 rounded-md border border-spark-border bg-spark-rail hover:bg-spark-subtle text-spark-ink font-medium text-sm transition"
          >
            Explore Demo Season (Week 4 of 12)
          </button>

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-spark-border" />
            <span className="mx-3 text-xs text-spark-muted">or with email</span>
            <div className="flex-grow border-t border-spark-border" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === "register" && (
              <div className="space-y-1">
                <label htmlFor="fullName" className="block text-xs font-medium text-spark-ink">
                  Full name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jordan Lee"
                  className="w-full rounded-md border border-spark-border bg-spark-canvas px-3 py-2 text-sm text-spark-ink focus:border-spark-accent focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="email" className="block text-xs font-medium text-spark-ink">
                Email address
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-md border border-spark-border bg-spark-canvas px-3 py-2 text-sm text-spark-ink focus:border-spark-accent focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="password" className="block text-xs font-medium text-spark-ink">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-md border border-spark-border bg-spark-canvas px-3 py-2 text-sm text-spark-ink focus:border-spark-accent focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-spark-friction"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-spark-ink hover:opacity-90 disabled:opacity-60 text-spark-canvas font-medium py-2.5 px-4 text-sm transition"
            >
              {busy ? "Signing in..." : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="text-xs text-center text-spark-muted">
            {mode === "login" ? "New to SPARK? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode(mode === "login" ? "register" : "login");
              }}
              className="font-semibold text-spark-ink hover:underline"
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
