export function getMondayOfWeek(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  const day = copy.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

export function addDays(d: Date, days: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatDayShort(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

export function formatTimeShort(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function snapMinutesTo15(mins: number): number {
  return Math.round(mins / 15) * 15;
}

export function hexToPastelBg(hex: string, opacity = 0.11): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "rgba(37, 99, 235, 0.11)";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

export function formatSkipReason(reason: string): string {
  return reason
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export interface SlotBlockLike {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
  state: string;
}

export interface SlotExternalLike {
  title: string;
  start_time: string;
  end_time: string;
  is_all_day: boolean;
}

export function findSlotConflict(
  start: Date,
  end: Date,
  blocks: SlotBlockLike[],
  externalEvents: SlotExternalLike[],
  excludeBlockId?: string
): string | null {
  const sMs = start.getTime();
  const eMs = end.getTime();

  for (const ev of externalEvents) {
    if (ev.is_all_day) continue;
    const evStart = new Date(ev.start_time).getTime();
    const evEnd = new Date(ev.end_time).getTime();
    if (evStart < eMs && evEnd > sMs) {
      return `Cannot overwrite synced event "${ev.title}". Only empty slots can be blocked.`;
    }
  }

  for (const b of blocks) {
    if (b.state === "SKIPPED" || b.id === excludeBlockId) continue;
    const bStart = new Date(b.start_time).getTime();
    const bEnd = new Date(b.end_time).getTime();
    if (bStart < eMs && bEnd > sMs) {
      return `Slot overlaps existing block "${b.title}". Only empty slots can be blocked.`;
    }
  }

  return null;
}

export function findNextEmptySlot(
  durationMins: number,
  blocks: SlotBlockLike[],
  externalEvents: SlotExternalLike[],
  fromDate: Date = new Date()
): { start: Date; end: Date } {
  const durMs = Math.max(15, durationMins) * 60_000;
  const cursor = new Date(fromDate);
  cursor.setSeconds(0, 0);
  const nextQuarter = Math.ceil((cursor.getMinutes() + 1) / 15) * 15;
  cursor.setMinutes(nextQuarter);

  // Search up to 7 days ahead in 15m steps
  for (let i = 0; i < 7 * 96; i++) {
    const candidateStart = new Date(cursor.getTime() + i * 15 * 60_000);
    const candidateEnd = new Date(candidateStart.getTime() + durMs);
    if (!findSlotConflict(candidateStart, candidateEnd, blocks, externalEvents)) {
      return { start: candidateStart, end: candidateEnd };
    }
  }

  return { start: cursor, end: new Date(cursor.getTime() + durMs) };
}
