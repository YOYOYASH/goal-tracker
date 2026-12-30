import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertCircle, Sparkles, X } from "lucide-react";
import { ApiError, apiFetch } from "../lib/api";
import type { ApproachFramingResponse, Goal, Season, SkipReason } from "../types/spark";
import { GOAL_COLOR_OPTIONS, GOAL_ICON_OPTIONS, GoalIcon } from "./GoalIcon";

interface GoalWizardModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  season: Season;
  onGoalCreated: (goal: Goal) => void;
}

export function GoalWizardModal({
  open,
  onOpenChange,
  season,
  onGoalCreated,
}: GoalWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState("");
  const [approachStatement, setApproachStatement] = useState("");
  const [framing, setFraming] = useState<ApproachFramingResponse | null>(null);
  const [checkingFraming, setCheckingFraming] = useState(false);

  const [targetBlocks, setTargetBlocks] = useState(4);
  const [blockDuration, setBlockDuration] = useState(60);
  const [finishLine, setFinishLine] = useState(season.end_date);
  const [colorHex, setColorHex] = useState<string>(GOAL_COLOR_OPTIONS[0].hex);
  const [iconSlug, setIconSlug] = useState<string>(GOAL_ICON_OPTIONS[0].slug);

  const [wish, setWish] = useState("");
  const [outcome, setOutcome] = useState("");
  const [obstacle, setObstacle] = useState("");
  const [fallbackAction, setFallbackAction] = useState("");
  const [fallbackDuration, setFallbackDuration] = useState(15);
  const [triggerCategory, setTriggerCategory] = useState<SkipReason>("LOW_ENERGY");

  const [softLimitPrompt, setSoftLimitPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setStep(1);
    setTitle("");
    setApproachStatement("");
    setFraming(null);
    setTargetBlocks(4);
    setBlockDuration(60);
    setFinishLine(season.end_date);
    setWish("");
    setOutcome("");
    setObstacle("");
    setFallbackAction("");
    setFallbackDuration(15);
    setSoftLimitPrompt(null);
    setError(null);
  };

  const checkFraming = async (textToCheck: string) => {
    if (!textToCheck.trim()) return;
    setCheckingFraming(true);
    try {
      const res = await apiFetch<ApproachFramingResponse>("/goals/approach-framing", {
        method: "POST",
        body: JSON.stringify({ text: textToCheck, use_llm: true }),
      });
      setFraming(res);
    } catch {
      // ignore non-critical check error
    } finally {
      setCheckingFraming(false);
    }
  };

  const submitGoal = async (acknowledgeSoftLimit = false) => {
    setError(null);
    setSaving(true);
    try {
      const created = await apiFetch<Goal>("/goals", {
        method: "POST",
        body: JSON.stringify({
          season_id: season.id,
          title,
          approach_statement: approachStatement,
          wish_statement: wish || undefined,
          outcome_vision: outcome || undefined,
          target_weekly_blocks: targetBlocks,
          default_block_duration_mins: blockDuration,
          finish_line_date: finishLine,
          color_hex: colorHex,
          icon_slug: iconSlug,
          acknowledge_soft_limit: acknowledgeSoftLimit,
          roadblock_plans: [
            {
              obstacle_trigger: obstacle,
              fallback_action: fallbackAction,
              fallback_duration_mins: fallbackDuration,
              trigger_category: triggerCategory,
            },
          ],
        }),
      });
      onGoalCreated(created);
      reset();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSoftLimitPrompt(err.message);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to save goal.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] z-50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-w-xl max-h-[90vh] overflow-y-auto bg-spark-canvas rounded-2xl border border-spark-border shadow-xl p-6 z-50">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-spark-border">
            <div>
              <Dialog.Title className="font-display text-xl font-semibold text-spark-ink">
                SPARK Goal Builder
              </Dialog.Title>
              <Dialog.Description className="text-xs text-spark-muted mt-0.5">
                Step {step} of 3 —{" "}
                {step === 1
                  ? "Specific & Positive Approach Framing (S + P)"
                  : step === 2
                  ? "Allocate Weekly Cadence & Visual Anchor (A)"
                  : "Crystal-Ball Roadblocks & WOOP Fallback (R)"}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close goal builder"
                className="rounded-lg p-1.5 text-spark-muted hover:bg-spark-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Stepper bar */}
          <div className="grid grid-cols-3 gap-2 my-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={`h-1.5 rounded-full ${
                  step >= n ? "bg-spark-accent" : "bg-spark-subtle"
                }`}
              />
            ))}
          </div>

          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-spark-ink">Goal Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Fuel energy with home-cooked meals"
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-sm font-semibold text-spark-ink">
                    Approach-Oriented Outcome Statement
                  </label>
                  <button
                    type="button"
                    onClick={() => checkFraming(approachStatement || title)}
                    disabled={checkingFraming}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-spark-accent hover:underline"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {checkingFraming ? "Checking..." : "Check Approach Framing"}
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={approachStatement}
                  onChange={(e) => setApproachStatement(e.target.value)}
                  onBlur={() => checkFraming(approachStatement)}
                  placeholder="Describe what you will actively do (avoid words like 'quit', 'stop', 'avoid')."
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                />
              </div>

              {framing && (
                <div
                  className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                    framing.is_avoidance
                      ? "border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/50"
                      : "border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/50"
                  }`}
                >
                  <div className="font-semibold text-spark-ink">
                    {framing.is_avoidance
                      ? `Avoidance phrasing detected (${framing.matched_terms.join(", ")})`
                      : "Strong approach-oriented phrasing"}
                  </div>
                  <p className="text-spark-muted">{framing.rationale}</p>
                  {framing.suggestions.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="font-semibold text-spark-ink">
                        Click a positive rewrite to apply:
                      </div>
                      {framing.suggestions.map((sug, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setApproachStatement(sug);
                            setFraming(null);
                          }}
                          className="block w-full text-left rounded-lg border border-amber-200 dark:border-amber-800 bg-spark-canvas hover:border-spark-accent px-2.5 py-2 text-xs text-spark-ink"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={!title.trim() || !approachStatement.trim()}
                  onClick={() => setStep(2)}
                  className="rounded-lg bg-spark-accent hover:bg-blue-800 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2"
                >
                  Next: Cadence & Color
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-spark-ink">
                    Weekly Target Blocks
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={targetBlocks}
                    onChange={(e) => setTargetBlocks(Math.max(1, Number(e.target.value)))}
                    className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-spark-ink">
                    Default Block Duration
                  </label>
                  <select
                    value={blockDuration}
                    onChange={(e) => setBlockDuration(Number(e.target.value))}
                    className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                  >
                    <option value={30}>30 minutes</option>
                    <option value={45}>45 minutes</option>
                    <option value={60}>60 minutes</option>
                    <option value={90}>90 minutes</option>
                    <option value={120}>120 minutes</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-spark-ink">
                  Finish Line Date (Default: Season End)
                </label>
                <input
                  type="date"
                  value={finishLine}
                  onChange={(e) => setFinishLine(e.target.value)}
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-spark-ink">Accent Color</label>
                <div className="flex flex-wrap gap-2">
                  {GOAL_COLOR_OPTIONS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setColorHex(c.hex)}
                      aria-label={c.label}
                      className={`h-8 w-8 rounded-full border-2 transition ${
                        colorHex === c.hex ? "border-spark-ink scale-110" : "border-transparent"
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-spark-ink">Goal Icon</label>
                <div className="grid grid-cols-4 gap-2">
                  {GOAL_ICON_OPTIONS.map((ic) => (
                    <button
                      key={ic.slug}
                      type="button"
                      onClick={() => setIconSlug(ic.slug)}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium ${
                        iconSlug === ic.slug
                          ? "border-spark-accent bg-blue-50 dark:bg-blue-950/60 text-spark-accent"
                          : "border-spark-border text-spark-ink"
                      }`}
                    >
                      <GoalIcon slug={ic.slug} className="h-3.5 w-3.5" color={colorHex} />
                      <span>{ic.label}</span>
                    </button>
                  ))}
                </div>
              </div>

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
                  className="rounded-lg bg-spark-accent hover:bg-blue-800 text-white font-semibold text-sm px-4 py-2"
                >
                  Next: WOOP Roadblocks
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-lg bg-spark-subtle border border-spark-border p-3 text-xs text-spark-muted">
                <strong>Crystal-Ball Exercise:</strong> Imagine this goal slips in Week 5. What
                specific obstacle caused it, and what 15-minute fallback action keeps momentum alive?
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-spark-ink">Wish (Optional)</label>
                  <input
                    type="text"
                    value={wish}
                    onChange={(e) => setWish(e.target.value)}
                    placeholder="What do you genuinely wish to achieve?"
                    className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-spark-ink">Outcome (Optional)</label>
                  <input
                    type="text"
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                    placeholder="How will life feel once achieved?"
                    className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-spark-ink">
                  IF Obstacle Trigger (Mandatory)
                </label>
                <input
                  type="text"
                  value={obstacle}
                  onChange={(e) => setObstacle(e.target.value)}
                  placeholder="e.g. Exhausted after late afternoon meetings"
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-spark-ink">
                  THEN Fallback Action (Mandatory)
                </label>
                <input
                  type="text"
                  value={fallbackAction}
                  onChange={(e) => setFallbackAction(e.target.value)}
                  placeholder="e.g. Complete a 15-minute light outline or single warm-up drill"
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-spark-ink">Fallback Duration</label>
                  <select
                    value={fallbackDuration}
                    onChange={(e) => setFallbackDuration(Number(e.target.value))}
                    className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                  >
                    <option value={15}>15 minutes</option>
                    <option value={20}>20 minutes</option>
                    <option value={30}>30 minutes</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-spark-ink">Friction Category</label>
                  <select
                    value={triggerCategory}
                    onChange={(e) => setTriggerCategory(e.target.value as SkipReason)}
                    className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
                  >
                    <option value="LOW_ENERGY">Low Energy</option>
                    <option value="OVERRUN">Meeting Overrun</option>
                    <option value="DISTRACTION">Distraction</option>
                    <option value="EXTERNAL_INTERRUPTION">External Interruption</option>
                    <option value="SCOPE_CREEP">Scope Creep</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
              </div>

              {softLimitPrompt && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-spark-caution">
                    <AlertCircle className="h-4 w-4" />
                    Focus Advisory (3–5 Goal Cap)
                  </div>
                  <p className="text-spark-ink">{softLimitPrompt}</p>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => submitGoal(true)}
                    className="rounded-lg bg-spark-caution text-white font-semibold px-3 py-1.5"
                  >
                    Confirm & Add 6th Goal Anyway
                  </button>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-spark-friction">
                  {error}
                </div>
              )}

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
                  disabled={saving || !obstacle.trim() || !fallbackAction.trim()}
                  onClick={() => submitGoal(false)}
                  className="rounded-lg bg-spark-accent hover:bg-blue-800 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2"
                >
                  {saving ? "Saving Goal..." : "Pin Goal to Season"}
                </button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
