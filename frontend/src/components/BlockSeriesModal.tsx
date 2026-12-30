import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Repeat, Trash2, X } from "lucide-react";
import { apiFetch } from "../lib/api";
import { getMondayOfWeek } from "../lib/time";
import type { BlockSeries, EnergyLevel, Goal, SupportArea } from "../types/spark";

interface BlockSeriesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  seriesList: BlockSeries[];
  goals: Goal[];
  supportAreas: SupportArea[];
  anchorDate: Date;
  onChanged: () => void;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function BlockSeriesModal({
  open,
  onOpenChange,
  seriesList,
  goals,
  supportAreas,
  anchorDate,
  onChanged,
}: BlockSeriesModalProps) {
  const [title, setTitle] = useState("");
  const [targetKey, setTargetKey] = useState(() => (goals[0] ? `goal:${goals[0].id}` : ""));
  const [days, setDays] = useState<number[]>([0, 2, 4]);
  const [startTime, setStartTime] = useState("08:30");
  const [durationMins, setDurationMins] = useState(60);
  const [energy, setEnergy] = useState<EnergyLevel>("HIGH");
  const [whereStmt, setWhereStmt] = useState("");
  const [whatStmt, setWhatStmt] = useState("");
  const [saving, setSaving] = useState(false);

  const toggleDay = (idx: number) => {
    setDays((prev) =>
      prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx].sort()
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || days.length === 0) return;
    setSaving(true);
    try {
      const mon = getMondayOfWeek(anchorDate);
      const weekStr = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(
        mon.getDate()
      ).padStart(2, "0")}`;

      await apiFetch("/block-series", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          goal_id: targetKey.startsWith("goal:") ? targetKey.slice(5) : null,
          support_area_id: targetKey.startsWith("support:") ? targetKey.slice(8) : null,
          days_of_week: days,
          local_start_time: startTime,
          duration_mins: durationMins,
          energy_level: energy,
          where_statement: whereStmt,
          what_statement: whatStmt,
          materialize_for_week_start: weekStr,
        }),
      });
      setTitle("");
      setWhereStmt("");
      setWhatStmt("");
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/block-series/${id}`, { method: "DELETE" });
    onChanged();
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] z-50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-w-xl max-h-[90vh] overflow-y-auto bg-spark-canvas rounded-2xl border border-spark-border shadow-xl p-6 z-50 space-y-4">
          <div className="flex items-start justify-between border-b border-spark-border pb-3">
            <div>
              <Dialog.Title className="font-display text-lg font-semibold text-spark-ink flex items-center gap-2">
                <Repeat className="h-4 w-4 text-spark-accent" />
                Recurring Implementation Intentions
              </Dialog.Title>
              <Dialog.Description className="text-xs text-spark-muted">
                Templates materialize into concrete blocks for the active week and Sunday Review Calendar Cleanse.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="p-1.5 rounded-lg text-spark-muted hover:bg-spark-subtle">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {seriesList.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-spark-ink">Active Recurring Series</div>
              {seriesList.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-lg border border-spark-border p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-spark-ink">{s.title}</div>
                    <div className="text-spark-muted">
                      {s.days_of_week.map((d) => WEEKDAYS[d]).join(", ")} at {s.local_start_time} (
                      {s.duration_mins}m · {s.energy_level})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(s.id)}
                    aria-label={`Delete recurring series ${s.title}`}
                    className="p-1.5 text-slate-400 hover:text-spark-friction"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleCreate} className="space-y-3 pt-2 border-t border-spark-border">
            <div className="text-xs font-bold text-spark-ink">New Recurring Template</div>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Morning Deep Work Block"
              className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
            />
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day, idx) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleDay(idx)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                    days.includes(idx)
                      ? "bg-spark-accent text-white border-spark-accent"
                      : "bg-spark-canvas text-spark-ink border-spark-border"
                  }`}
                >
                  {day}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select
                value={targetKey || (goals[0] ? `goal:${goals[0].id}` : "")}
                onChange={(e) => setTargetKey(e.target.value)}
                className="rounded-lg border border-spark-border px-2 py-2 text-xs"
              >
                {goals.map((g) => (
                  <option key={g.id} value={`goal:${g.id}`}>
                    {g.title}
                  </option>
                ))}
                {supportAreas.map((a) => (
                  <option key={a.id} value={`support:${a.id}`}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-lg border border-spark-border px-2 py-2 text-xs"
              >
                {["07:00", "08:00", "08:30", "09:00", "10:00", "13:00", "15:00", "17:00", "19:00"].map(
                  (t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  )
                )}
              </select>
              <select
                value={durationMins}
                onChange={(e) => setDurationMins(Number(e.target.value))}
                className="rounded-lg border border-spark-border px-2 py-2 text-xs"
              >
                {[30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </div>

            <div className="grid sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={whereStmt}
                onChange={(e) => setWhereStmt(e.target.value)}
                placeholder="Where (e.g. Study desk)"
                className="rounded-lg border border-spark-border px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                value={whatStmt}
                onChange={(e) => setWhatStmt(e.target.value)}
                placeholder="What first action?"
                className="rounded-lg border border-spark-border px-3 py-1.5 text-xs"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <select
                value={energy}
                onChange={(e) => setEnergy(e.target.value as EnergyLevel)}
                className="rounded-lg border border-spark-border px-2.5 py-1.5 text-xs"
              >
                <option value="HIGH">High Energy</option>
                <option value="MEDIUM">Medium Energy</option>
                <option value="LOW">Low Energy</option>
              </select>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-spark-accent hover:bg-blue-800 text-white text-xs font-semibold px-4 py-2"
              >
                {saving ? "Creating..." : "Create & Materialize Week"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
