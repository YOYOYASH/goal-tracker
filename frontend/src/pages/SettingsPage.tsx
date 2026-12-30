import React, { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calendar,
  Database,
  Download,
  KeyRound,
  RefreshCw,
  Trash2,
  Webhook,
} from "lucide-react";
import { ThemeToggle } from "../components/ThemeToggle";
import { useAuth } from "../context/AuthContext";
import { apiDownload, apiFetch } from "../lib/api";
import type { IntegrationSettings, WebhookSubscription } from "../types/spark";

export function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const searchParams = new URLSearchParams(useSearch());

  const [fullName, setFullName] = useState(user?.full_name || "");
  const [timezone, setTimezone] = useState(user?.timezone || "UTC");

  const [llmProvider, setLlmProvider] = useState("gemini");
  const [llmModel, setLlmModel] = useState("");
  const [llmBaseUrl, setLlmBaseUrl] = useState("");
  const [llmApiKey, setLlmApiKey] = useState("");

  const [icsUrl, setIcsUrl] = useState("");
  const [overlayCalendars, setOverlayCalendars] = useState("primary");

  const [whName, setWhName] = useState("");
  const [whUrl, setWhUrl] = useState("");
  const [whSecret, setWhSecret] = useState("");

  const [notice, setNotice] = useState<string | null>(
    searchParams.get("gcal") === "connected" ? "Google Calendar connected and synced." : null
  );

  const settingsQuery = useQuery({
    queryKey: ["integration-settings"],
    queryFn: () => apiFetch<IntegrationSettings>("/integrations/settings"),
  });

  const webhooksQuery = useQuery({
    queryKey: ["webhooks"],
    queryFn: () => apiFetch<WebhookSubscription[]>("/webhooks"),
  });

  useEffect(() => {
    if (user) {
      setFullName(user.full_name);
      setTimezone(user.timezone);
    }
  }, [user]);

  useEffect(() => {
    const s = settingsQuery.data;
    if (!s) return;
    if (s.llm_provider) setLlmProvider(s.llm_provider);
    setLlmModel(s.llm_model || "");
    setLlmBaseUrl(s.llm_base_url || "");
    setIcsUrl(s.gcal_ics_url || "");
    setOverlayCalendars(s.gcal_overlay_calendar_ids.join(", "));
  }, [settingsQuery.data]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/auth/me", {
      method: "PATCH",
      body: JSON.stringify({ full_name: fullName, timezone }),
    });
    await refreshUser();
    showNotice("Profile and timezone saved.");
  };

  const saveLlm = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/integrations/settings", {
      method: "PATCH",
      body: JSON.stringify({
        llm_provider: llmProvider,
        llm_model: llmModel || null,
        llm_base_url: llmBaseUrl || null,
        llm_api_key: llmApiKey || undefined,
      }),
    });
    setLlmApiKey("");
    void qc.invalidateQueries({ queryKey: ["integration-settings"] });
    showNotice("AI Coach credentials encrypted with AES-256 and saved.");
  };

  const connectGoogleOAuth = async () => {
    try {
      const res = await apiFetch<{ auth_url: string }>("/integrations/gcal/auth-url");
      window.location.href = res.auth_url;
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend .env, or use ICS URL below."
      );
    }
  };

  const saveGcalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const ids = overlayCalendars
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    await apiFetch("/integrations/settings", {
      method: "PATCH",
      body: JSON.stringify({
        gcal_ics_url: icsUrl || "",
        gcal_overlay_calendar_ids: ids.length ? ids : ["primary"],
      }),
    });
    void qc.invalidateQueries({ queryKey: ["integration-settings"] });
    showNotice("Calendar integration settings saved.");
  };

  const syncNow = async () => {
    const res = await apiFetch<{
      pushed_blocks: number;
      pulled_block_deletions: number;
      overlay_events_synced: number;
    }>("/integrations/gcal/sync", { method: "POST" });
    void qc.invalidateQueries({ queryKey: ["integration-settings"] });
    void qc.invalidateQueries({ queryKey: ["time-blocks"] });
    void qc.invalidateQueries({ queryKey: ["external-events"] });
    void qc.invalidateQueries({ queryKey: ["telemetry"] });
    showNotice(
      `Synced ${res.pushed_blocks} pushed, ${res.pulled_block_deletions} removed, & ${res.overlay_events_synced} overlay events.`
    );
  };

  const addWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whUrl.trim()) return;
    await apiFetch("/webhooks", {
      method: "POST",
      body: JSON.stringify({
        name: whName.trim() || "Analytics Hook",
        url: whUrl.trim(),
        secret: whSecret.trim() || undefined,
      }),
    });
    setWhName("");
    setWhUrl("");
    setWhSecret("");
    void qc.invalidateQueries({ queryKey: ["webhooks"] });
    showNotice("Webhook subscription created.");
  };

  return (
    <div className="min-h-screen bg-spark-rail">
      <header className="h-14 bg-spark-canvas border-b border-spark-border px-4 sm:px-8 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="inline-flex items-center gap-2 text-sm font-semibold text-spark-ink hover:text-spark-accent"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Workspace
        </button>
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-spark-muted">Integrations & Data Portability</span>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-6 sm:p-10 space-y-6">
        {notice && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-4 py-3 text-xs font-semibold text-spark-healthy">
            {notice}
          </div>
        )}

        {/* Profile & Timezone */}
        <section className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-4">
          <h2 className="text-base font-bold text-spark-ink">Profile & Local Timezone</h2>
          <form onSubmit={saveProfile} className="grid sm:grid-cols-3 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-spark-ink">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-spark-ink">IANA Timezone</label>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="Asia/Kolkata or America/New_York"
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="rounded-md bg-spark-ink hover:opacity-90 text-spark-canvas text-sm font-medium py-2 px-4"
            >
              Save Profile
            </button>
          </form>
        </section>

        {/* Two-Way Google Calendar Sync */}
        <section className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-spark-ink flex items-center gap-2">
                <Calendar className="h-4 w-4 text-spark-accent" />
                Two-Way Google Calendar Connection
              </h2>
              <p className="text-xs text-spark-muted mt-0.5">
                Syncs SPARK blocks to a dedicated "SPARK Time Blocks" secondary Google Calendar and
                overlays primary/selected meetings as read-only busy slots.
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold shrink-0 ${
                settingsQuery.data?.gcal_connected
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-spark-healthy"
                  : "bg-spark-subtle text-spark-muted"
              }`}
            >
              {settingsQuery.data?.gcal_connected ? "OAuth Connected" : "Not Connected"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={connectGoogleOAuth}
              className="rounded-lg bg-spark-ink hover:opacity-90 text-spark-canvas text-xs font-semibold px-4 py-2"
            >
              {settingsQuery.data?.gcal_connected
                ? "Reconnect Google Account"
                : "Connect Google Calendar (OAuth 2.0)"}
            </button>

            {(settingsQuery.data?.gcal_connected || settingsQuery.data?.gcal_ics_url) && (
              <button
                type="button"
                onClick={syncNow}
                className="inline-flex items-center gap-1.5 rounded-lg border border-spark-border hover:bg-slate-50 text-xs font-semibold px-3 py-2"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Now
              </button>
            )}

            {settingsQuery.data?.gcal_connected && (
              <button
                type="button"
                onClick={async () => {
                  await apiFetch("/integrations/gcal/disconnect", { method: "POST" });
                  void qc.invalidateQueries({ queryKey: ["integration-settings"] });
                  showNotice("Google Calendar disconnected.");
                }}
                className="rounded-lg border border-rose-200 text-spark-friction text-xs font-semibold px-3 py-2"
              >
                Disconnect
              </button>
            )}
          </div>

          <form onSubmit={saveGcalSettings} className="space-y-3 pt-2 border-t border-spark-border">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">
                  Overlay Calendar IDs (comma-separated)
                </label>
                <input
                  type="text"
                  value={overlayCalendars}
                  onChange={(e) => setOverlayCalendars(e.target.value)}
                  placeholder="primary"
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">
                  ICS Feed URL Fallback (no OAuth required)
                </label>
                <input
                  type="url"
                  value={icsUrl}
                  onChange={(e) => setIcsUrl(e.target.value)}
                  placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-lg border border-spark-accent text-spark-accent hover:bg-blue-50 text-xs font-semibold px-4 py-2"
            >
              Save Calendar Overlay / ICS Settings
            </button>
          </form>
        </section>

        {/* AI Coach BYOK (AES-256 Encrypted) */}
        <section className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-spark-ink flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-spark-accent" />
              Read-Only AI Coach Provider (AES-256 Encrypted)
            </h2>
            <p className="text-xs text-spark-muted mt-0.5">
              Optional BYOK key for conversational synthesis. Deterministic telemetry audits always
              work with zero key. Keys are encrypted at rest with AES-256-GCM.
            </p>
          </div>

          <form onSubmit={saveLlm} className="space-y-3">
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">Provider</label>
                <select
                  value={llmProvider}
                  onChange={(e) => setLlmProvider(e.target.value)}
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="openai_compatible">OpenAI-Compatible / Ollama</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">Model (Optional)</label>
                <input
                  type="text"
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  placeholder="gemini-2.0-flash / gpt-4o-mini"
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">
                  API Key {settingsQuery.data?.has_llm_key ? "(Saved)" : ""}
                </label>
                <input
                  type="password"
                  value={llmApiKey}
                  onChange={(e) => setLlmApiKey(e.target.value)}
                  placeholder={settingsQuery.data?.has_llm_key ? "••••••••••••" : "Paste API key"}
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                />
              </div>
            </div>

            {llmProvider === "openai_compatible" && (
              <input
                type="url"
                value={llmBaseUrl}
                onChange={(e) => setLlmBaseUrl(e.target.value)}
                placeholder="http://localhost:11434/v1"
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
              />
            )}

            <button
              type="submit"
              className="rounded-md bg-spark-ink hover:opacity-90 text-spark-canvas text-xs font-medium px-4 py-2"
            >
              Save Encrypted Key
            </button>
          </form>
        </section>

        {/* Data Exports, Rolling Backups & Webhooks */}
        <section className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-spark-ink flex items-center gap-2">
              <Database className="h-4 w-4 text-spark-accent" />
              Data Portability, Backups & Webhooks
            </h2>
            <p className="text-xs text-spark-muted">
              Download your full SPARK history anytime or subscribe downstream analytics webhooks.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => apiDownload("/exports/json", "spark-export.json")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-spark-border hover:bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" /> Export Full JSON
            </button>
            <button
              type="button"
              onClick={() => apiDownload("/exports/csv", "spark-time-blocks.csv")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-spark-border hover:bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" /> Export TimeBlocks CSV
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await apiFetch<{ file: string }>("/backups/run", { method: "POST" });
                showNotice(`Rolling backup saved (${res.file}).`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-spark-border hover:bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              Run Rolling Backup Now
            </button>
          </div>

          <div className="pt-3 border-t border-spark-border space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-spark-ink">
              <Webhook className="h-3.5 w-3.5" />
              Outbound Analytics Webhooks (HMAC-SHA256 Signed)
            </div>

            {webhooksQuery.data?.map((w) => (
              <div
                key={w.id}
                className="flex items-center justify-between rounded-lg border border-spark-border p-2.5 text-xs"
              >
                <div>
                  <div className="font-semibold text-spark-ink">{w.name}</div>
                  <div className="text-spark-muted truncate max-w-md">{w.url}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/webhooks/${w.id}`, { method: "DELETE" });
                    void qc.invalidateQueries({ queryKey: ["webhooks"] });
                  }}
                  aria-label={`Delete webhook ${w.name}`}
                  className="p-1.5 text-slate-400 hover:text-spark-friction"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}

            <form onSubmit={addWebhook} className="grid sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder="Hook Name"
                className="rounded-lg border border-spark-border px-2.5 py-1.5 text-xs"
              />
              <input
                type="url"
                required
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                placeholder="https://example.com/hook"
                className="sm:col-span-2 rounded-lg border border-spark-border px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-spark-ink text-spark-canvas text-xs font-semibold px-3 py-1.5"
              >
                Add Webhook
              </button>
            </form>
          </div>
        </section>
      </main>
    </div>
  );
}
