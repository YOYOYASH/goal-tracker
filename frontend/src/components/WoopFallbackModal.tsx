import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CalendarClock, ShieldAlert, X, Zap } from "lucide-react";
import { ApiError, apiFetch } from "../lib/api";
import type { RoadblockPlan, SkipReason, SkipResponse, TimeBlock } from "../types/spark";

interface WoopFallbackModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  block: TimeBlock | null;
  onResolved: (res: SkipResponse) => void;
}

const SKIP_REASONS: Array<{ value: SkipReason; label: string }> = [
  { value: "LOW_ENERGY", label: "Low Energy / Fatigue" },
  { value: "OVERRUN", label: "Previous Meeting Overrun" },
  { value: "DISTRACTION", label: "Distraction / Context Switch" },
  { value: "EXTERNAL_INTERRUPTION", label: "External Interruption" },
  { value: "SCOPE_CREEP", label: "Task Felt Too Big (Scope Creep)" },
  { value: "OTHER", label: "Other Friction" },
];

export function WoopFallbackModal({
  open,
  onOpenChange,
  block,
  onResolved,
}: WoopFallbackModalProps) {
  const [skipReason, setSkipReason] = useState<SkipReason>("LOW_ENERGY");
  const [skipNotes, setSkipNotes] = useState("");
  const [roadblocks, setRoadblocks] = useState<RoadblockPlan[]>([]);
  const [selectedRbId, setSelectedRbId] = useState<string>("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !block) return;
    setError(null);
    setSkipNotes("");
    const tomorrow = new Date(new Date(block.start_time).getTime() + 24 * 3600_000);
    const localIso = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
    setRescheduleTime(localIso);

    void (async () => {
      try {
        const preview = await apiFetch<SkipResponse>(`/time-blocks/${block.id}/skip`, {
          method: "POST",
          body: JSON.stringify({ action: "PREVIEW", skip_reason: skipReason }),
        });
        setRoadblocks(preview.available_roadblocks);
        setSelectedRbId(
          preview.triggered_roadblock?.id || preview.available_roadblocks[0]?.id || ""
        );
      } catch {
        setRoadblocks([]);
      }
    })();
  }, [open, block]);

  const activeRb = roadblocks.find((r) => r.id === selectedRbId) || roadblocks[0];

  const executeAction = async (action: "USE_FALLBACK" | "RESCHEDULE" | "SKIP") => {
    if (!block) return;
    setError(null);
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        action,
        skip_reason: skipReason,
        skip_notes: skipNotes || undefined,
      };
      if (action === "USE_FALLBACK" && activeRb) {
        payload.roadblock_plan_id = activeRb.id;
      }
      if (action === "RESCHEDULE" && rescheduleTime) {
        payload.reschedule_start_time = new Date(rescheduleTime).toISOString();
      }
      const res = await apiFetch<SkipResponse>(`/time-blocks/${block.id}/skip`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      onResolved(res);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update block.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px] z-50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-w-lg bg-spark-canvas rounded-2xl border border-spark-border shadow-xl p-6 z-50 space-y-4">
          <div className="flex items-start justify-between border-b border-spark-border pb-3">
            <div>
              <Dialog.Title className="font-display text-lg font-semibold text-spark-ink">
                WOOP Dynamic Roadblock Recovery
              </Dialog.Title>
              <Dialog.Description className="text-xs text-spark-muted mt-0.5">
                {block?.title} — Shrink friction to preserve your 80% consistency rhythm.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="p-1.5 rounded-lg text-spark-muted hover:bg-spark-subtle">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-spark-ink">What friction occurred?</label>
            <select
              value={skipReason}
              onChange={(e) => setSkipReason(e.target.value as SkipReason)}
              className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
            >
              {SKIP_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          {activeRb ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/50 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-spark-caution">
                  <Zap className="h-4 w-4" />
                  Saved If-Then Contingency ({activeRb.fallback_duration_mins}m)
                </span>
                {roadblocks.length > 1 && (
                  <select
                    value={activeRb.id}
                    onChange={(e) => setSelectedRbId(e.target.value)}
                    className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px]"
                  >
                    {roadblocks.map((r, i) => (
                      <option key={r.id} value={r.id}>
                        Plan {i + 1}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="text-xs text-spark-ink space-y-1">
                <p>
                  <strong>IF:</strong> {activeRb.obstacle_trigger}
                </p>
                <p>
                  <strong>THEN:</strong> {activeRb.fallback_action}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => executeAction("USE_FALLBACK")}
                className="w-full rounded-lg bg-spark-caution hover:bg-amber-800 text-white text-sm font-semibold py-2 px-4 transition"
              >
                Use {activeRb.fallback_duration_mins}-Minute Fallback Action
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-spark-border bg-spark-subtle p-3 text-xs text-spark-muted">
              No WOOP fallback attached (Support Area or unassigned block). You can reschedule or log
              the skip reason below.
            </div>
          )}

          {/* Option 2: Reschedule */}
          <div className="rounded-xl border border-spark-border p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-spark-ink">
              <CalendarClock className="h-4 w-4 text-spark-accent" />
              Reschedule to Open Buffer
            </div>
            <div className="flex items-center gap-2">
              <input
                type="datetime-local"
                value={rescheduleTime}
                onChange={(e) => setRescheduleTime(e.target.value)}
                className="flex-1 rounded-lg border border-spark-border px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => executeAction("RESCHEDULE")}
                className="rounded-lg border border-spark-accent text-spark-accent hover:bg-blue-50 text-xs font-semibold px-3 py-1.5"
              >
                Reschedule
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-spark-friction"
            >
              {error}
            </div>
          )}

          {/* Option 3: Confirm Skip */}
          <div className="space-y-2 pt-1 border-t border-spark-border">
            <input
              type="text"
              value={skipNotes}
              onChange={(e) => setSkipNotes(e.target.value)}
              placeholder="Optional friction note for Sunday Review..."
              className="w-full rounded-lg border border-spark-border px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => executeAction("SKIP")}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-950/80 text-spark-friction text-xs font-semibold py-2"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Confirm Skip & Log Root Cause
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
