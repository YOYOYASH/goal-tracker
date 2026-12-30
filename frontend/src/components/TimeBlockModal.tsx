import React, { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Check, Trash2, X } from "lucide-react";
import { ApiError } from "../lib/api";
import { findSlotConflict } from "../lib/time";
import type {
  BlockState,
  EnergyLevel,
  ExternalCalendarEvent,
  Goal,
  SupportArea,
  TimeBlock,
} from "../types/spark";

interface TimeBlockModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  block: TimeBlock | null;
  draftRange: { start: Date; end: Date; title?: string; goalId?: string; supportAreaId?: string; energy?: EnergyLevel; taskId?: string } | null;
  goals: Goal[];
  supportAreas: SupportArea[];
  blocks?: TimeBlock[];
  externalEvents?: ExternalCalendarEvent[];
  onSave: (payload: {
    id?: string;
    title: string;
    goal_id?: string | null;
    support_area_id?: string | null;
    task_id?: string | null;
    start_time: string;
    end_time: string;
    energy_level: EnergyLevel;
    state?: BlockState;
    where_statement: string;
    what_statement: string;
  }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onTriggerWoop: (block: TimeBlock) => void;
}

function toLocalDateTimeInputs(d: Date): { date: string; time: string } {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(Math.floor(d.getMinutes() / 15) * 15).padStart(2, "0");
  return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${mi}` };
}

export function TimeBlockModal({
  open,
  onOpenChange,
  block,
  draftRange,
  goals,
  supportAreas,
  blocks = [],
  externalEvents = [],
  onSave,
  onDelete,
  onTriggerWoop,
}: TimeBlockModalProps) {
  const [title, setTitle] = useState("");
  const [targetKey, setTargetKey] = useState("");
  const [dateStr, setDateStr] = useState("");
  const [timeStr, setTimeStr] = useState("09:00");
  const [durationMins, setDurationMins] = useState(60);
  const [energy, setEnergy] = useState<EnergyLevel>("HIGH");
  const [whereStmt, setWhereStmt] = useState("");
  const [whatStmt, setWhatStmt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (block) {
      const s = new Date(block.start_time);
      const e = new Date(block.end_time);
      const { date, time } = toLocalDateTimeInputs(s);
      setTitle(block.title);
      setDateStr(date);
      setTimeStr(time);
      setDurationMins(Math.max(15, Math.round((e.getTime() - s.getTime()) / 60_000)));
      setEnergy(block.energy_level);
      setWhereStmt(block.where_statement);
      setWhatStmt(block.what_statement);
      if (block.goal_id) setTargetKey(`goal:${block.goal_id}`);
      else if (block.support_area_id) setTargetKey(`support:${block.support_area_id}`);
      else setTargetKey("");
    } else if (draftRange) {
      const { date, time } = toLocalDateTimeInputs(draftRange.start);
      setTitle(draftRange.title || "");
      setDateStr(date);
      setTimeStr(time);
      setDurationMins(
        Math.max(15, Math.round((draftRange.end.getTime() - draftRange.start.getTime()) / 60_000))
      );
      setEnergy(draftRange.energy || "HIGH");
      setWhereStmt("");
      setWhatStmt("");
      if (draftRange.goalId) setTargetKey(`goal:${draftRange.goalId}`);
      else if (draftRange.supportAreaId) setTargetKey(`support:${draftRange.supportAreaId}`);
      else if (goals[0]) setTargetKey(`goal:${goals[0].id}`);
      else if (supportAreas[0]) setTargetKey(`support:${supportAreas[0].id}`);
    }
  }, [open, block, draftRange, goals, supportAreas]);

  const liveConflict = useMemo(() => {
    if (!open || !dateStr || !timeStr) return null;
    const [hh, mm] = timeStr.split(":").map(Number);
    const [yr, mo, dy] = dateStr.split("-").map(Number);
    if (!yr || !mo || !dy || Number.isNaN(hh) || Number.isNaN(mm)) return null;
    const start = new Date(yr, mo - 1, dy, hh, mm, 0, 0);
    const end = new Date(start.getTime() + durationMins * 60_000);
    return findSlotConflict(start, end, blocks, externalEvents, block?.id);
  }, [open, dateStr, timeStr, durationMins, blocks, externalEvents, block?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !dateStr) return;
    if (liveConflict) {
      setError(liveConflict);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const [hh, mm] = timeStr.split(":").map(Number);
      const [yr, mo, dy] = dateStr.split("-").map(Number);
      const start = new Date(yr, mo - 1, dy, hh, mm, 0, 0);
      const end = new Date(start.getTime() + durationMins * 60_000);

      const goalId = targetKey.startsWith("goal:") ? targetKey.slice(5) : null;
      const supportId = targetKey.startsWith("support:") ? targetKey.slice(8) : null;

      await onSave({
        id: block?.id,
        title: title.trim(),
        goal_id: goalId,
        support_area_id: supportId,
        task_id: block?.task_id ?? draftRange?.taskId ?? null,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        energy_level: energy,
        where_statement: whereStmt,
        what_statement: whatStmt,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save time block.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] z-50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-w-lg bg-spark-canvas rounded-2xl border border-spark-border shadow-xl p-6 z-50 max-h-[90vh] overflow-y-auto">
          <div className="flex items-start justify-between pb-3 border-b border-spark-border">
            <div>
              <Dialog.Title className="font-display text-lg font-semibold text-spark-ink">
                {block ? "Time Block Details" : "Schedule Implementation Block"}
              </Dialog.Title>
              <Dialog.Description className="text-xs text-spark-muted">
                Capture When, Where, What, and Energy Level (FR-06 & FR-07).
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="p-1.5 rounded-lg text-spark-muted hover:bg-spark-subtle">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5 mt-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-spark-ink">Block Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Write API telemetry tests"
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">Goal or Support Area</label>
                <select
                  value={targetKey}
                  onChange={(e) => setTargetKey(e.target.value)}
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                >
                  <optgroup label="Season Goals">
                    {goals.map((g) => (
                      <option key={g.id} value={`goal:${g.id}`}>
                        {g.title}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Support Areas (Non-Goal Ops)">
                    {supportAreas.map((a) => (
                      <option key={a.id} value={`support:${a.id}`}>
                        {a.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">Energy Tier</label>
                <select
                  value={energy}
                  onChange={(e) => setEnergy(e.target.value as EnergyLevel)}
                  className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
                >
                  <option value="HIGH">High Energy (Deep Work)</option>
                  <option value="MEDIUM">Medium Energy (Collaborative)</option>
                  <option value="LOW">Low Energy (Shallow/Admin)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">Date</label>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="w-full rounded-lg border border-spark-border px-2.5 py-2 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">Start Time</label>
                <input
                  type="time"
                  step={900}
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  className="w-full rounded-lg border border-spark-border px-2.5 py-2 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-spark-ink">Duration</label>
                <select
                  value={durationMins}
                  onChange={(e) => setDurationMins(Number(e.target.value))}
                  className="w-full rounded-lg border border-spark-border px-2.5 py-2 text-xs"
                >
                  {[15, 30, 45, 60, 75, 90, 120, 150, 180].map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-spark-ink">
                Where (Physical or Digital Environment)
              </label>
              <input
                type="text"
                value={whereStmt}
                onChange={(e) => setWhereStmt(e.target.value)}
                placeholder="e.g. Home desk, phone in another room, notifications off"
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-spark-ink">
                What (Concrete First Action)
              </label>
              <input
                type="text"
                value={whatStmt}
                onChange={(e) => setWhatStmt(e.target.value)}
                placeholder="e.g. Open test_spark_api.py and write first assertion"
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-xs"
              />
            </div>

            {(liveConflict || error) && (
              <div
                role="alert"
                className="rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-spark-friction"
              >
                {error || liveConflict}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-spark-border">
              {block ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onSave({
                        id: block.id,
                        title: title.trim() || block.title,
                        goal_id: block.goal_id,
                        support_area_id: block.support_area_id,
                        start_time: block.start_time,
                        end_time: block.end_time,
                        energy_level: energy,
                        state: "COMPLETED",
                        where_statement: whereStmt,
                        what_statement: whatStmt,
                      });
                      onOpenChange(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-spark-healthy text-white text-xs font-semibold px-3 py-2"
                  >
                    <Check className="h-3.5 w-3.5" /> Complete
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onTriggerWoop(block);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-spark-caution text-xs font-semibold px-3 py-2"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" /> Struggling / Skip
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDelete(block.id);
                      onOpenChange(false);
                    }}
                    aria-label="Delete time block"
                    className="p-2 rounded-lg text-slate-400 hover:text-spark-friction hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={saving || Boolean(liveConflict)}
                className="rounded-md bg-spark-ink hover:opacity-90 disabled:opacity-50 text-spark-canvas text-sm font-medium px-4 py-2"
              >
                {saving ? "Saving..." : block ? "Save Changes" : "Schedule Block"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
