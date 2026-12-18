import React, { useState } from "react";
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  Heart,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import type {
  AICoachResponse,
  BuddyReaction,
  TelemetrySummary,
} from "../types/spark";

interface RightSidebarProps {
  telemetry: TelemetrySummary | undefined;
  reactions: BuddyReaction[];
  onOpenSundayReview: () => void;
}

const QUICK_TRIGGERS = [
  { id: "audit_week", label: "Audit My Week" },
  { id: "where_time_went", label: "Where Did My Time Go?" },
  { id: "off_track_goals", label: "Address Off-Track Goals" },
  { id: "friction_diagnostic", label: "Friction Diagnostic" },
] as const;

export function RightSidebar({
  telemetry,
  reactions,
  onOpenSundayReview,
}: RightSidebarProps) {
  const [tab, setTab] = useState<"telemetry" | "coach">("telemetry");
  const [prompt, setPrompt] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachResult, setCoachResult] = useState<AICoachResponse | null>(null);
  const [showTools, setShowTools] = useState(false);

  const runCoach = async (opts: {
    quick_action?: "audit_week" | "where_time_went" | "off_track_goals" | "friction_diagnostic";
    prompt?: string;
  }) => {
    setCoachLoading(true);
    try {
      const res = await apiFetch<AICoachResponse>("/coach/query", {
        method: "POST",
        body: JSON.stringify({
          ...opts,
          week_number: telemetry?.week_number,
        }),
      });
      setCoachResult(res);
      setTab("coach");
    } finally {
      setCoachLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    const text = prompt.trim();
    setPrompt("");
    await runCoach({ prompt: text });
  };

  const score = telemetry?.consistency_score ?? 0;
  const healthy = score >= 80;

  return (
    <aside
      aria-label="Reflection and Coaching Engine"
      className="w-full lg:w-[328px] shrink-0 bg-spark-rail border-l border-spark-border flex flex-col h-full overflow-y-auto"
    >
      {/* Tab switcher */}
      <div className="p-3 border-b border-spark-border bg-white flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setTab("telemetry")}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
            tab === "telemetry"
              ? "bg-spark-ink text-white"
              : "text-spark-muted hover:bg-slate-100"
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          Telemetry
        </button>
        <button
          type="button"
          onClick={() => setTab("coach")}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
            tab === "coach"
              ? "bg-spark-ink text-white"
              : "text-spark-muted hover:bg-slate-100"
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          AI Coach
        </button>
      </div>

      {tab === "telemetry" ? (
        <div className="p-4 space-y-4">
          {/* Consistency Score Card */}
          <div className="rounded-xl border border-spark-border bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-spark-muted">
                Week {telemetry?.week_number ?? 1} Consistency
              </span>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                  healthy
                    ? "bg-emerald-50 text-spark-healthy"
                    : "bg-amber-50 text-spark-caution"
                }`}
              >
                Target 80%
              </span>
            </div>

            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-spark-ink">{score.toFixed(0)}%</span>
              <span className="text-xs text-spark-muted">
                {(telemetry?.completed_blocks ?? 0) + (telemetry?.fallback_completed_blocks ?? 0)} /{" "}
                {telemetry?.actioned_or_elapsed_blocks ?? 0} blocks
              </span>
            </div>

            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden relative">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, score)}%`,
                  backgroundColor: healthy ? "#047857" : "#D97706",
                }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-spark-ink/50"
                style={{ left: "80%" }}
                title="80% sustainable target"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded-lg bg-slate-50 p-1.5">
                <div className="text-xs font-bold text-spark-healthy">
                  {telemetry?.fallback_completed_blocks ?? 0}
                </div>
                <div className="text-[10px] text-spark-muted">Fallbacks</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-1.5">
                <div className="text-xs font-bold text-spark-friction">
                  {telemetry?.skipped_blocks ?? 0}
                </div>
                <div className="text-[10px] text-spark-muted">Skipped</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-1.5">
                <div className="text-xs font-bold text-spark-ink">
                  {telemetry?.support_area_hours ?? 0}h
                </div>
                <div className="text-[10px] text-spark-muted">Ops (Isolated)</div>
              </div>
            </div>
          </div>

          {/* Deterministic Hours-per-Goal Bar Chart (FR-16) */}
          <div className="rounded-xl border border-spark-border bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-spark-ink">Hours per Goal (Planned vs Done)</h3>
            </div>

            {!telemetry || telemetry.goals.length === 0 ? (
              <p className="text-xs text-spark-muted">Add Season Goals to inspect allocation.</p>
            ) : (
              <div className="space-y-3">
                {telemetry.goals.map((g) => {
                  const doneHrs = +(g.completed_hours + g.fallback_completed_hours).toFixed(1);
                  const maxScale = Math.max(g.target_weekly_hours, g.planned_hours, doneHrs, 1);
                  const plannedW = Math.min(100, (g.planned_hours / maxScale) * 100);
                  const doneW = Math.min(100, (doneHrs / maxScale) * 100);

                  const badgeCls =
                    g.health_badge === "ON_TRACK"
                      ? "bg-emerald-50 text-spark-healthy"
                      : g.health_badge === "AT_RISK"
                      ? "bg-amber-50 text-spark-caution"
                      : "bg-rose-50 text-spark-friction";

                  const badgeLabel =
                    g.health_badge === "ON_TRACK"
                      ? "On Track"
                      : g.health_badge === "AT_RISK"
                      ? "At Risk"
                      : "Off Track";

                  return (
                    <div key={g.goal_id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-spark-ink truncate">{g.goal_title}</span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${badgeCls}`}>
                          {badgeLabel}
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 rounded-full relative overflow-hidden">
                        <div
                          className="absolute inset-y-0 left-0 rounded-full opacity-30"
                          style={{ width: `${plannedW}%`, backgroundColor: g.color_hex }}
                          title={`Planned: ${g.planned_hours}h`}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-full transition-all"
                          style={{ width: `${doneW}%`, backgroundColor: g.color_hex }}
                          title={`Completed: ${doneHrs}h`}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] text-spark-muted">
                        <span>{doneHrs}h done · {g.planned_hours}h planned</span>
                        <span>Target {g.target_weekly_hours}h</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Buddy Reactions Feed */}
          {reactions.length > 0 && (
            <div className="rounded-xl border border-spark-border bg-white p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-spark-ink">
                <Heart className="h-3.5 w-3.5 text-spark-friction" />
                Accountability Reactions
              </div>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {reactions.slice(0, 5).map((r) => (
                  <div key={r.id} className="text-xs bg-slate-50 rounded-lg p-2">
                    <div className="flex items-center gap-1.5 font-semibold text-spark-ink">
                      <span>{r.emoji}</span>
                      <span>{r.sender_name}</span>
                    </div>
                    {r.message && <p className="text-spark-muted mt-0.5">{r.message}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenSundayReview}
            className="w-full rounded-xl bg-spark-ink hover:bg-slate-800 text-white text-xs font-semibold py-2.5 px-4 transition"
          >
            Start Sunday Review (Week {telemetry?.week_number ?? 1})
          </button>
        </div>
      ) : (
        <div className="p-4 flex-1 flex flex-col gap-3">
          <div className="rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2 flex items-start gap-2 text-xs text-spark-ink">
            <ShieldCheck className="h-4 w-4 text-spark-accent shrink-0 mt-0.5" />
            <span>
              <strong>Read-Only Audit Mode:</strong> AI Coach inspects your telemetry and suggests
              adjustments without writing to your calendar.
            </span>
          </div>

          {/* Quick Audit Triggers */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TRIGGERS.map((q) => (
              <button
                key={q.id}
                type="button"
                disabled={coachLoading}
                onClick={() => runCoach({ quick_action: q.id })}
                className="rounded-lg border border-spark-border bg-white hover:border-spark-accent hover:text-spark-accent px-2.5 py-1.5 text-xs font-semibold text-spark-ink transition"
              >
                {q.label}
              </button>
            ))}
          </div>

          {/* Response Card */}
          <div className="flex-1 rounded-xl border border-spark-border bg-white p-3.5 overflow-y-auto space-y-3 min-h-[220px]">
            {coachLoading ? (
              <div className="flex items-center gap-2 text-xs text-spark-muted py-6 justify-center">
                <Sparkles className="h-4 w-4 animate-spin text-spark-accent" />
                Auditing calendar telemetry...
              </div>
            ) : coachResult ? (
              <>
                <div className="flex items-center justify-between text-[11px] text-spark-muted">
                  <span className="font-semibold text-spark-accent">
                    {coachResult.mode === "llm" ? "LLM + Telemetry Audit" : "Deterministic Audit"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTools((v) => !v)}
                    className="inline-flex items-center gap-1 hover:text-spark-ink"
                  >
                    {showTools ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    {coachResult.tool_calls.length} read-only tools
                  </button>
                </div>

                {showTools && (
                  <div className="space-y-1.5 border-y border-slate-100 py-2">
                    {coachResult.tool_calls.map((tc) => (
                      <div key={tc.tool_name} className="rounded bg-slate-50 p-2 text-[11px]">
                        <div className="font-semibold text-spark-ink">{tc.tool_name}</div>
                        <div className="text-spark-muted">{tc.summary}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-xs text-spark-ink whitespace-pre-wrap leading-relaxed">
                  {coachResult.answer}
                </div>
              </>
            ) : (
              <div className="text-xs text-spark-muted space-y-2 py-4">
                <p>Ask a question or click an audit trigger above to compare your planned intentions against logged blocks.</p>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask about your time & goals..."
              className="flex-1 rounded-lg border border-spark-border bg-white px-3 py-2 text-xs focus:border-spark-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={coachLoading || !prompt.trim()}
              aria-label="Send to AI Coach"
              className="rounded-lg bg-spark-accent hover:bg-blue-800 disabled:opacity-50 text-white p-2"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
