import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { apiFetch } from "../lib/api";
import { getMondayOfWeek } from "../lib/time";
import type { Season } from "../types/spark";

interface SeasonCreateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (s: Season) => void;
}

export function SeasonCreateModal({ open, onOpenChange, onCreated }: SeasonCreateModalProps) {
  const mon = getMondayOfWeek(new Date());
  const defaultStart = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(mon.getDate()).padStart(2, "0")}`;

  const [title, setTitle] = useState("Season 1 — 12-Week Sprint");
  const [startDate, setStartDate] = useState(defaultStart);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const s = await apiFetch<Season>("/seasons", {
        method: "POST",
        body: JSON.stringify({ title, start_date: startDate, is_active: true }),
      });
      onCreated(s);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] z-50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-w-md bg-spark-canvas rounded-2xl border border-spark-border shadow-xl p-6 z-50 space-y-4">
          <div className="flex items-center justify-between border-b border-spark-border pb-3">
            <Dialog.Title className="font-display text-lg font-semibold text-spark-ink">
              Launch 12-Week Season
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="p-1 rounded-lg text-spark-muted hover:bg-spark-subtle">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-spark-ink">Season Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-spark-ink">
                Sprint Start Date (12 weeks auto-computed)
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-spark-border px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-spark-accent hover:bg-blue-800 text-white font-semibold py-2.5 text-sm"
            >
              {saving ? "Creating Season..." : "Start 12-Week Season"}
            </button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
