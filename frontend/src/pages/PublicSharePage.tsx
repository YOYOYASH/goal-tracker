import React, { useEffect, useState } from "react";
import { useParams } from "wouter";
import { CheckCircle2, Lock, Send } from "lucide-react";
import { SparkLogo } from "../components/SparkLogo";
import { ThemeToggle } from "../components/ThemeToggle";
import { apiFetch, getWsBase } from "../lib/api";
import type { BuddyReaction, PublicShareData } from "../types/spark";

const REACTION_EMOJIS = ["🔥", "👏", "💪", "🚀", "❤️", "⭐"];

export function PublicSharePage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicShareData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [senderName, setSenderName] = useState("Accountability Buddy");
  const [message, setMessage] = useState("");
  const [selectedEmoji, setSelectedEmoji] = useState("🔥");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;

    const load = async () => {
      try {
        const res = await apiFetch<PublicShareData>(`/share/${token}`, { skipAuth: true });
        if (active) setData(res);
      } catch {
        if (active) setError("This accountability share link is invalid or has been disabled.");
      }
    };
    void load();

    const wsUrl = `${getWsBase()}/ws/share/${token}`;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          if (parsed.type === "reaction_added" && parsed.reaction) {
            const reaction = parsed.reaction as BuddyReaction;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    reactions: [
                      reaction,
                      ...prev.reactions.filter((r) => r.id !== reaction.id),
                    ],
                  }
                : prev
            );
          }
        } catch {
          // ignore malformed ws message
        }
      };
    } catch {
      // fallback polling handles updates if ws fails
    }

    return () => {
      active = false;
      ws?.close();
    };
  }, [token]);

  const sendReaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSending(true);
    try {
      const created = await apiFetch<BuddyReaction>(`/share/${token}/reactions`, {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({
          emoji: selectedEmoji,
          sender_name: senderName.trim() || "Accountability Buddy",
          message: message.trim() || undefined,
        }),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              reactions: [created, ...prev.reactions.filter((r) => r.id !== created.id)],
            }
          : prev
      );
      setMessage("");
    } finally {
      setSending(false);
    }
  };

  if (error) {
    return (
      <div className="min-h-screen bg-spark-rail flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-spark-border p-8 text-center space-y-2">
          <h1 className="font-display text-xl font-semibold text-spark-ink">Link unavailable</h1>
          <p className="text-sm text-spark-muted">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-spark-rail flex items-center justify-center text-sm text-spark-muted">
        Loading accountability snapshot...
      </div>
    );
  }

  const healthy = data.consistency_score >= data.target_consistency;

  return (
    <div className="min-h-screen bg-spark-rail py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Header Card */}
        <div className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <SparkLogo className="h-7 w-7" />
              <span className="font-display font-bold text-sm text-spark-ink">
                SPARK Accountability
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs text-spark-muted">
                <Lock className="h-3.5 w-3.5" />
                Private calendar details redacted
              </span>
              <ThemeToggle />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-spark-accent">
                Week {data.week_number} of {data.total_weeks}
              </p>
              <h1 className="font-display text-2xl font-semibold text-spark-ink mt-0.5">
                {data.owner_first_name}’s {data.season_title}
              </h1>
            </div>

            <div className="rounded-xl bg-spark-rail border border-spark-border px-4 py-2.5 text-right">
              <div className="text-xs text-spark-muted">Weekly Consistency</div>
              <div
                className={`text-2xl font-bold ${
                  healthy ? "text-spark-healthy" : "text-spark-caution"
                }`}
              >
                {data.consistency_score.toFixed(0)}%
              </div>
            </div>
          </div>
        </div>

        {/* Goal Progress Meters */}
        <div className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-4">
          <h2 className="text-sm font-bold text-spark-ink">Season Goals Progress</h2>
          <div className="space-y-3">
            {data.goals.map((g) => (
              <div key={g.id} className="rounded-xl border border-spark-border p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-spark-ink">{g.title}</span>
                  <span className="text-xs font-semibold text-spark-muted">
                    {g.completed_blocks} / {g.target_weekly_blocks} blocks
                  </span>
                </div>
                <p className="text-xs text-spark-muted">{g.approach_statement}</p>
                <div className="h-2 w-full bg-spark-subtle rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${g.progress_pct}%`, backgroundColor: g.color_hex }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Leave a Buddy Reaction (No Account Required) */}
        <div className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-spark-ink">
            <CheckCircle2 className="h-4 w-4 text-spark-healthy" />
            Send Encouragement (No Login Required)
          </div>

          <form onSubmit={sendReaction} className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {REACTION_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setSelectedEmoji(em)}
                  className={`h-10 w-10 rounded-xl border text-lg transition ${
                    selectedEmoji === em
                      ? "border-spark-accent bg-blue-50 dark:bg-blue-950/60 scale-105"
                      : "border-spark-border bg-spark-canvas hover:bg-spark-subtle"
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Your name"
                className="rounded-lg border border-spark-border px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Optional note (e.g. Keep crushing Week 4!)"
                className="sm:col-span-2 rounded-lg border border-spark-border px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 rounded-md bg-spark-ink hover:opacity-90 text-spark-canvas text-xs font-medium px-4 py-2"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? "Sending..." : `Send ${selectedEmoji} Reaction`}
            </button>
          </form>

          {data.reactions.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-spark-border">
              {data.reactions.map((r) => (
                <div key={r.id} className="rounded-lg bg-spark-rail px-3 py-2 text-xs">
                  <span className="mr-1.5">{r.emoji}</span>
                  <strong className="text-spark-ink">{r.sender_name}</strong>
                  {r.message && <span className="text-spark-muted"> — {r.message}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
