import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Copy, Sparkles } from "lucide-react";
import { ThemeToggle } from "../components/ThemeToggle";
import { apiFetch } from "../lib/api";
import { formatSkipReason } from "../lib/time";
import type {
  AICoachResponse,
  Goal,
  GoalStatus,
  Season,
  TelemetrySummary,
  WeeklyReview,
} from "../types/spark";

export function SundayReviewPage() {
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [goalStatuses, setGoalStatuses] = useState<Record<string, GoalStatus>>({});
  const [frictionSummary, setFrictionSummary] = useState("");
  const [adjustmentPlan, setAdjustmentPlan] = useState("");
  const [clearOrphans, setClearOrphans] = useState(true);
  const [prepopulateNext, setPrepopulateNext] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submittedReview, setSubmittedReview] = useState<WeeklyReview | null>(null);
  const [copied, setCopied] = useState(false);

  const seasonsQuery = useQuery({
    queryKey: ["seasons"],
    queryFn: () => apiFetch<Season[]>("/seasons"),
  });
  const activeSeason = seasonsQuery.data?.find((s) => s.is_active) || seasonsQuery.data?.[0];

  const weekNum = selectedWeek ?? activeSeason?.current_week_number ?? 1;

  const goalsQuery = useQuery({
    queryKey: ["goals", activeSeason?.id],
    enabled: Boolean(activeSeason?.id),
    queryFn: () => apiFetch<Goal[]>(`/seasons/${activeSeason!.id}/goals`),
  });

  const telemetryQuery = useQuery({
    queryKey: ["telemetry", activeSeason?.id, weekNum],
    enabled: Boolean(activeSeason?.id),
    queryFn: () =>
      apiFetch<TelemetrySummary>(
        `/telemetry/weekly?season_id=${activeSeason!.id}&week_number=${weekNum}`
      ),
  });

  const reviewQuery = useQuery({
    queryKey: ["review", activeSeason?.id, weekNum],
    enabled: Boolean(activeSeason?.id),
    queryFn: () =>
      apiFetch<WeeklyReview>(`/reviews/${weekNum}?season_id=${activeSeason!.id}`),
  });

  useEffect(() => {
    if (goalsQuery.data) {
      const init: Record<string, GoalStatus> = {};
      for (const g of goalsQuery.data) init[g.id] = g.status;
      setGoalStatuses(init);
    }
  }, [goalsQuery.data]);

  useEffect(() => {
    if (reviewQuery.data) {
      setFrictionSummary(reviewQuery.data.friction_summary || "");
      setAdjustmentPlan(reviewQuery.data.adjustment_plan || "");
      if (reviewQuery.data.is_submitted) {
        setSubmittedReview(reviewQuery.data);
      }
    }
  }, [reviewQuery.data]);

  const draftFrictionWithAi = async () => {
    const res = await apiFetch<AICoachResponse>("/coach/query", {
      method: "POST",
      body: JSON.stringify({ quick_action: "friction_diagnostic", week_number: weekNum }),
    });
    setFrictionSummary(res.answer);
  };

  const handleSubmitReview = async () => {
    if (!activeSeason) return;
    setSaving(true);
    try {
      const saved = await apiFetch<WeeklyReview>(
        `/reviews/${weekNum}?season_id=${activeSeason.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            goal_statuses: goalStatuses,
            friction_summary: frictionSummary,
            adjustment_plan: adjustmentPlan,
            submit: true,
            clear_orphan_blocks: clearOrphans,
            prepopulate_next_week: prepopulateNext,
          }),
        }
      );
      setSubmittedReview(saved);
      void qc.invalidateQueries({ queryKey: ["goals"] });
      void qc.invalidateQueries({ queryKey: ["time-blocks"] });
      void qc.invalidateQueries({ queryKey: ["telemetry"] });
    } finally {
      setSaving(false);
    }
  };

  const telemetry = telemetryQuery.data;

  return (
    <div className="min-h-screen bg-spark-rail">
      <header className="h-14 bg-spark-canvas border-b border-spark-border px-4 sm:px-8 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="inline-flex items-center gap-2 text-sm font-semibold text-spark-ink hover:text-spark-accent"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Calendar
        </button>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-spark-muted">Reviewing Week:</label>
          <select
            value={weekNum}
            onChange={(e) => {
              setSubmittedReview(null);
              setSelectedWeek(Number(e.target.value));
            }}
            className="rounded-lg border border-spark-border px-2.5 py-1 text-xs font-semibold"
          >
            {Array.from({ length: activeSeason?.total_weeks || 12 }, (_, i) => i + 1).map((w) => (
              <option key={w} value={w}>
                Week {w}
              </option>
            ))}
          </select>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-6 sm:p-10 space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-spark-ink">
            Guided Sunday Review — Week {weekNum}
          </h1>
          <p className="text-sm text-spark-muted">
            Close the weekly execution loop across 5 calm steps and prepare your upcoming sprint.
          </p>
        </div>

        {/* 5-step progress tabs */}
        <div className="grid grid-cols-5 gap-2">
          {[
            "1. Goal Health",
            "2. Friction",
            "3. Schedule Audit",
            "4. Adjustments",
            "5. Cleanse & Share",
          ].map((label, idx) => {
            const n = (idx + 1) as 1 | 2 | 3 | 4 | 5;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setStep(n)}
                className={`rounded-lg py-2 px-2 text-xs font-semibold border transition ${
                  step === n
                    ? "bg-spark-ink text-spark-canvas border-spark-ink"
                    : "bg-spark-canvas text-spark-muted border-spark-border hover:text-spark-ink"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="bg-spark-canvas rounded-2xl border border-spark-border p-6 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-spark-ink">Step 1: Goal Health Audit</h2>
              <p className="text-xs text-spark-muted">
                Assign Green (On Track), Amber (At Risk), or Red (Off Track) status to each Season Goal.
              </p>
              <div className="space-y-3">
                {goalsQuery.data?.map((g) => {
                  const current = goalStatuses[g.id] || g.status;
                  const gTel = telemetry?.goals.find((x) => x.goal_id === g.id);
                  return (
                    <div
                      key={g.id}
                      className="rounded-xl border border-spark-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-bold text-sm text-spark-ink">{g.title}</div>
                        <div className="text-xs text-spark-muted">
                          {gTel
                            ? `${(gTel.completed_hours + gTel.fallback_completed_hours).toFixed(
                                1
                              )}h logged / ${gTel.target_weekly_hours}h weekly target`
                            : g.approach_statement}
                        </div>
                      </div>
                      <div className="inline-flex rounded-lg border border-spark-border p-0.5 bg-spark-rail">
                        {(
                          [
                            { id: "ON_TRACK", label: "Green", cls: "bg-spark-healthy text-white" },
                            { id: "AT_RISK", label: "Yellow", cls: "bg-spark-caution text-white" },
                            { id: "OFF_TRACK", label: "Red", cls: "bg-spark-friction text-white" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setGoalStatuses((prev) => ({ ...prev, [g.id]: opt.id }))
                            }
                            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                              current === opt.id ? opt.cls : "text-spark-muted"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-lg bg-spark-accent text-white text-sm font-semibold px-4 py-2"
                >
                  Next: Friction Diagnostic
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-spark-ink">Step 2: Friction Diagnostic</h2>
                <button
                  type="button"
                  onClick={draftFrictionWithAi}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-spark-accent hover:underline"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate AI Friction Summary
                </button>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-slate-50 p-3.5">
                  <div className="text-xs text-spark-muted">Consistency Score</div>
                  <div className="text-2xl font-bold text-spark-ink mt-0.5">
                    {telemetry?.consistency_score ?? 0}%
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3.5">
                  <div className="text-xs text-spark-muted">Skipped Blocks</div>
                  <div className="text-2xl font-bold text-spark-friction mt-0.5">
                    {telemetry?.skipped_blocks ?? 0}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3.5">
                  <div className="text-xs text-spark-muted">WOOP Fallback Activation</div>
                  <div className="text-2xl font-bold text-spark-healthy mt-0.5">
                    {telemetry?.fallback_activation_rate ?? 0}%
                  </div>
                </div>
              </div>

              {telemetry && telemetry.skip_breakdown.length > 0 ? (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-spark-ink">Skip Root Causes</div>
                  {telemetry.skip_breakdown.map((item) => (
                    <div key={item.reason} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium text-spark-ink">
                          {formatSkipReason(item.reason)}
                        </span>
                        <span className="text-spark-muted">
                          {item.count} ({item.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-spark-friction rounded-full"
                          style={{ width: `${item.percentage}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-spark-muted">
                  Zero skipped blocks recorded for Week {weekNum}.
                </p>
              )}

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-lg border border-spark-border px-4 py-2 text-sm font-semibold"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="rounded-lg bg-spark-accent text-white text-sm font-semibold px-4 py-2"
                >
                  Next: Schedule Audit
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-spark-ink">
                Step 3: Schedule Audit (Planned vs Logged Hours)
              </h2>
              <div className="space-y-3">
                {telemetry?.goals.map((g) => {
                  const done = +(g.completed_hours + g.fallback_completed_hours).toFixed(2);
                  return (
                    <div
                      key={g.goal_id}
                      className="rounded-xl border border-spark-border p-3.5 flex items-center justify-between text-xs"
                    >
                      <span className="font-bold text-spark-ink">{g.goal_title}</span>
                      <span className="text-spark-muted">
                        <strong>{done}h</strong> logged / {g.planned_hours}h planned (target{" "}
                        {g.target_weekly_hours}h)
                      </span>
                    </div>
                  );
                })}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-spark-muted">
                    Support Areas (Isolated from Consistency)
                  </span>
                  <span className="font-bold text-spark-ink">
                    {telemetry?.support_area_hours ?? 0}h logged
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="text-xs font-bold text-spark-ink">Energy Alignment</div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {telemetry?.energy_distribution.map((e) => (
                    <div key={e.energy_level} className="rounded-lg border border-spark-border p-3">
                      <div className="font-bold text-spark-ink">{e.energy_level}</div>
                      <div className="text-spark-muted mt-1">
                        {e.completed_hours}h / {e.planned_hours}h planned
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-lg border border-spark-border px-4 py-2 text-sm font-semibold"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="rounded-lg bg-spark-accent text-white text-sm font-semibold px-4 py-2"
                >
                  Next: Forward Adjustments
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-spark-ink">Step 4: Forward Adjustments</h2>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-spark-ink">
                  What created friction this week?
                </label>
                <textarea
                  rows={3}
                  value={frictionSummary}
                  onChange={(e) => setFrictionSummary(e.target.value)}
                  placeholder="Note recurring distractions, overruns, or low-energy blocks..."
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-spark-ink">
                  One concrete process improvement for Week {Math.min(12, weekNum + 1)}
                </label>
                <textarea
                  rows={3}
                  value={adjustmentPlan}
                  onChange={(e) => setAdjustmentPlan(e.target.value)}
                  placeholder="e.g. Move deep coding to 8:30 AM and cap afternoon admin to 30m..."
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="rounded-lg border border-spark-border px-4 py-2 text-sm font-semibold"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(5)}
                  className="rounded-lg bg-spark-accent text-white text-sm font-semibold px-4 py-2"
                >
                  Next: Calendar Cleanse
                </button>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-spark-ink">
                Step 5: Calendar Cleanse & Accountability Snapshot
              </h2>

              <label className="flex items-start gap-2.5 rounded-xl border border-spark-border p-3.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearOrphans}
                  onChange={(e) => setClearOrphans(e.target.checked)}
                  className="mt-1"
                />
                <div>
                  <div className="font-semibold text-spark-ink">Clear stale & orphan blocks</div>
                  <div className="text-xs text-spark-muted">
                    Remove uncompleted past planned blocks from Week {weekNum} while preserving
                    completed and skipped logs.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-spark-border p-3.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={prepopulateNext}
                  onChange={(e) => setPrepopulateNext(e.target.checked)}
                  className="mt-1"
                />
                <div>
                  <div className="font-semibold text-spark-ink">
                    Pre-populate recurring blocks for Week {Math.min(12, weekNum + 1)}
                  </div>
                  <div className="text-xs text-spark-muted">
                    Materialize your active recurring implementation intentions into next week.
                  </div>
                </div>
              </label>

              {submittedReview && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-spark-healthy">
                    <CheckCircle2 className="h-4 w-4" />
                    Week {weekNum} Sunday Review Submitted ({submittedReview.consistency_score}% Consistency)
                  </div>
                  {submittedReview.share_token && (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={`${window.location.origin}/share/${submittedReview.share_token}`}
                        className="flex-1 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            `${window.location.origin}/share/${submittedReview.share_token}`
                          );
                          setCopied(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-spark-healthy text-white text-xs font-semibold px-3 py-1.5"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copied ? "Copied" : "Copy Buddy Link"}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="rounded-lg border border-spark-border px-4 py-2 text-sm font-semibold"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSubmitReview}
                  className="rounded-lg bg-spark-healthy hover:bg-emerald-800 text-white text-sm font-semibold px-5 py-2"
                >
                  {saving ? "Finalizing..." : "Complete & Submit Review"}
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
