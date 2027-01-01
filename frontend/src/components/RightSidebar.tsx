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
  { id: "audit_week", label: "Review my week" },
  { id: "where_time_went", label: "Where did time go?" },
  { id: "off_track_goals", label: "Goals behind schedule" },
  { id: "friction_diagnostic", label: "What slowed me down?" },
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
      data-tour="coach-section"
      aria-label="Weekly Progress and AI Helper"
      className="w-full lg:w-[320px] shrink-0 bg-spark-rail border-l border-spark-border flex flex-col h-full overflow-y-auto"
    >
      {/* Clean hairline segmented header */}
      <div className="px-4 py-2.5 border-b border-spark-border flex items-center gap-1">
        <button
          type="button"
          onClick={() => setTab("telemetry")}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
            tab === "telemetry"
              ? "bg-spark-canvas text-spark-ink shadow-sm border border-spark-border"
              : "text-spark-muted hover:text-spark-ink"
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          Progress
        </button>
        <button
          type="button"
          onClick={() => setTab("coach")}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
            tab === "coach"
              ? "bg-spark-canvas text-spark-ink shadow-sm border border-spark-border"
              : "text-spark-muted hover:text-spark-ink"
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          AI Helper
        </button>
      </div>

      {tab === "telemetry" ? (
        <div className="flex flex-col flex-1 divide-y divide-spark-border">
          {/* Flush Completion Readout */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-spark-muted">
                Week {telemetry?.week_number ?? 1} completion
              </span>
              <span className={healthy ? "font-semibold text-spark-healthy" : "font-semibold text-spark-caution"}>
                Goal: 80%
              </span>
            </div>

            <div className="flex items-baseline justify-between">
              <span className="font-display text-3xl font-semibold tracking-tight text-spark-ink">
                {score.toFixed(0)}%
              </span>
              <span className="text-xs text-spark-muted">
                {(telemetry?.completed_blocks ?? 0) + (telemetry?.fallback_completed_blocks ?? 0)} of{" "}
                {telemetry?.actioned_or_elapsed_blocks ?? 0} sessions
              </span>
            </div>

            <div className="h-1.5 w-full bg-spark-subtle rounded-full overflow-hidden relative">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, score)}%`,
                  backgroundColor: healthy ? "rgb(var(--spark-healthy))" : "rgb(var(--spark-caution))",
                }}
              />
              <div
                className="absolute top-0 bottom-0 w-px bg-spark-ink/60"
                style={{ left: "80%" }}
                title="80% sustainable goal"
              />
            </div>

            <div className="grid grid-cols-3 divide-x divide-spark-border pt-1 text-center">
              <div className="pr-2">
                <div className="text-sm font-semibold text-spark-ink">
                  {telemetry?.fallback_completed_blocks ?? 0}
                </div>
                <div className="text-[11px] text-spark-muted">Plan B used</div>
              </div>
              <div className="px-2">
                <div className="text-sm font-semibold text-spark-ink">
                  {telemetry?.skipped_blocks ?? 0}
                </div>
                <div className="text-[11px] text-spark-muted">Skipped</div>
              </div>
              <div className="pl-2">
                <div className="text-sm font-semibold text-spark-ink">
                  {telemetry?.support_area_hours ?? 0}h
                </div>
                <div className="text-[11px] text-spark-muted">Everyday</div>
              </div>
            </div>
          </div>

          {/* Hours-per-Goal Bar Chart */}
          <div className="p-4 space-y-3">
            <h3 className="text-xs font-semibold text-spark-ink">Hours per goal</h3>

            {!telemetry || telemetry.goals.length === 0 ? (
              <p className="text-xs text-spark-muted">Add goals to see your weekly hours here.</p>
            ) : (
              <div className="space-y-3.5">
                {telemetry.goals.map((g) => {
                  const doneHrs = +(g.completed_hours + g.fallback_completed_hours).toFixed(1);
                  const maxScale = Math.max(g.target_weekly_hours, g.planned_hours, doneHrs, 1);
                  const plannedW = Math.min(100, (g.planned_hours / maxScale) * 100);
                  const doneW = Math.min(100, (doneHrs / maxScale) * 100);

                  const statusColor =
                    g.health_badge === "ON_TRACK"
                      ? "text-spark-healthy"
                      : g.health_badge === "AT_RISK"
                      ? "text-spark-caution"
                      : "text-spark-friction";

                  const badgeLabel =
                    g.health_badge === "ON_TRACK"
                      ? "On track"
                      : g.health_badge === "AT_RISK"
                      ? "At risk"
                      : "Off track";

                  return (
                    <div key={g.goal_id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-spark-ink truncate">{g.goal_title}</span>
                        <span className={`text-[11px] font-medium shrink-0 ${statusColor}`}>
                          {badgeLabel}
                        </span>
                      </div>
                      <div className="h-2 w-full bg-spark-subtle rounded-full relative overflow-hidden">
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
                      <div className="flex justify-between text-[11px] text-spark-muted">
                        <span>{doneHrs}h done · {g.planned_hours}h planned</span>
                        <span>{g.target_weekly_hours}h goal</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Buddy Reactions Feed */}
          {reactions.length > 0 && (
            <div className="p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-spark-ink">
                <Heart className="h-3.5 w-3.5 text-spark-friction" />
                Notes from friends
              </div>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {reactions.slice(0, 5).map((r) => (
                  <div key={r.id} className="text-xs border-l-2 border-spark-border pl-2.5 py-0.5">
                    <div className="flex items-center gap-1.5 font-medium text-spark-ink">
                      <span>{r.emoji}</span>
                      <span>{r.sender_name}</span>
                    </div>
                    {r.message && <p className="text-spark-muted mt-0.5">{r.message}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-4 mt-auto">
            <button
              type="button"
              onClick={onOpenSundayReview}
              className="w-full rounded-md bg-spark-ink hover:opacity-90 text-spark-canvas text-xs font-medium py-2.5 px-4 transition"
            >
              Start weekly review (Week {telemetry?.week_number ?? 1})
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 flex-1 flex flex-col gap-3">
          <div className="border-l-2 border-spark-accent pl-2.5 py-0.5 flex items-start gap-2 text-xs text-spark-muted">
            <ShieldCheck className="h-4 w-4 text-spark-accent shrink-0 mt-0.5" />
            <span>
              <strong className="text-spark-ink">Read-only helper:</strong> reviews your week and
              suggests improvements without editing your calendar.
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
                className="rounded-md border border-spark-border bg-spark-canvas hover:border-spark-ink px-2.5 py-1 text-xs font-medium text-spark-ink transition"
              >
                {q.label}
              </button>
            ))}
          </div>

          {/* Response Area */}
          <div className="flex-1 rounded-lg border border-spark-border bg-spark-canvas p-3.5 overflow-y-auto space-y-3 min-h-[220px]">
            {coachLoading ? (
              <div className="flex items-center gap-2 text-xs text-spark-muted py-6 justify-center">
                <Sparkles className="h-4 w-4 animate-spin text-spark-accent" />
                Reviewing your schedule...
              </div>
            ) : coachResult ? (
              <>
                <div className="flex items-center justify-between text-[11px] text-spark-muted">
                  <span className="font-medium text-spark-accent">
                    {coachResult.mode === "llm" ? "AI Summary" : "Weekly Summary"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTools((v) => !v)}
                    className="inline-flex items-center gap-1 hover:text-spark-ink"
                  >
                    {showTools ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    {coachResult.tool_calls.length} checks
                  </button>
                </div>

                {showTools && (
                  <div className="space-y-1.5 border-y border-spark-border py-2">
                    {coachResult.tool_calls.map((tc) => (
                      <div key={tc.tool_name} className="rounded-md bg-spark-subtle p-2 text-[11px]">
                        <div className="font-medium text-spark-ink">{tc.tool_name}</div>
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
              <div className="text-xs text-spark-muted py-4 leading-relaxed">
                Pick a quick question above or ask anything to compare your planned sessions with
                what you actually got done.
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask about your schedule & goals..."
              className="flex-1 rounded-md border border-spark-border bg-spark-canvas px-3 py-2 text-xs focus:border-spark-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={coachLoading || !prompt.trim()}
              aria-label="Send to AI Helper"
              className="rounded-md bg-spark-ink hover:opacity-90 disabled:opacity-40 text-spark-canvas p-2"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
