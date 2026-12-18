import React, { useState } from "react";
import { CalendarClock, CheckCircle2, ShieldCheck, Zap } from "lucide-react";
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
    <div className="min-h-screen bg-white flex flex-col lg:flex-row">
      {/* Left framing column */}
      <div className="lg:w-[54%] bg-spark-rail border-b lg:border-b-0 lg:border-r border-spark-border p-8 lg:p-16 flex flex-col justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-spark-accent flex items-center justify-center text-white">
            <Zap className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-spark-ink">SPARK</span>
        </div>

        <div className="max-w-xl my-10 lg:my-0 space-y-6">
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-spark-ink leading-tight">
            Turn 12-week goals into scheduled calendar reality.
          </h1>
          <p className="text-base text-spark-muted leading-relaxed">
            Pin 3 to 5 approach-framed goals beside your daily calendar, attach WOOP fallback plans
            for low-energy days, and sustain an 80% consistency rhythm without fragile daily streaks.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-2">
            <div className="bg-white border border-spark-border rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-spark-ink font-semibold text-sm">
                <CalendarClock className="h-4 w-4 text-spark-accent" />
                15-minute time blocking
              </div>
              <p className="text-xs text-spark-muted leading-relaxed">
                Drag tasks onto your 1, 3, or 7-day grid alongside read-only Google Calendar busy slots.
              </p>
            </div>
            <div className="bg-white border border-spark-border rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-spark-ink font-semibold text-sm">
                <ShieldCheck className="h-4 w-4 text-spark-healthy" />
                Dynamic WOOP fallbacks
              </div>
              <p className="text-xs text-spark-muted leading-relaxed">
                When friction hits, resize any block to its pre-configured 15-minute fallback with one click.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-spark-muted">
          <CheckCircle2 className="h-4 w-4 text-spark-healthy shrink-0" />
          <span>Local-ready data exports (JSON & CSV), encrypted credentials, and zero streak guilt.</span>
        </div>
      </div>

      {/* Right auth card */}
      <div className="lg:w-[46%] flex items-center justify-center p-8 lg:p-16">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold text-spark-ink">
              {mode === "login" ? "Sign in to your workspace" : "Create your SPARK account"}
            </h2>
            <p className="text-sm text-spark-muted">
              {mode === "login"
                ? "Pick up your active 12-week Season or test the seeded Week 4 demo."
                : "Start with a fresh 12-week Season and guided SPARK Goal Wizard."}
            </p>
          </div>

          <button
            type="button"
            onClick={handleDemo}
            disabled={busy}
            className="w-full py-2.5 px-4 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-50 text-spark-accent font-semibold text-sm transition flex items-center justify-center gap-2"
          >
            <Zap className="h-4 w-4" />
            Explore seeded Demo Season (Week 4 of 12)
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-spark-border" />
            <span className="mx-3 text-xs text-spark-muted">or continue with email</span>
            <div className="flex-grow border-t border-spark-border" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <div className="space-y-1.5">
                <label htmlFor="fullName" className="block text-sm font-medium text-spark-ink">
                  Full name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jordan Lee"
                  className="w-full rounded-lg border border-spark-border px-3.5 py-2.5 text-sm text-spark-ink focus:border-spark-accent focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-sm font-medium text-spark-ink">
                Email address
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-lg border border-spark-border px-3.5 py-2.5 text-sm text-spark-ink focus:border-spark-accent focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-spark-ink">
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
                className="w-full rounded-lg border border-spark-border px-3.5 py-2.5 text-sm text-spark-ink focus:border-spark-accent focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-spark-friction"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-spark-accent hover:bg-blue-800 disabled:opacity-60 text-white font-semibold py-2.5 px-4 text-sm transition"
            >
              {busy ? "Signing in..." : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="text-sm text-center text-spark-muted">
            {mode === "login" ? "New to SPARK? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode(mode === "login" ? "register" : "login");
              }}
              className="font-semibold text-spark-accent hover:underline"
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
