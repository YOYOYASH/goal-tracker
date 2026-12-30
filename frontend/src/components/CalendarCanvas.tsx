import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  Repeat,
  Zap,
} from "lucide-react";
import { useTheme } from "../context/ThemeContext";
import type {
  ExternalCalendarEvent,
  Goal,
  SupportArea,
  TaskItem,
  TimeBlock,
} from "../types/spark";
import {
  addDays,
  findSlotConflict,
  formatDayShort,
  formatTimeShort,
  hexToPastelBg,
  isSameLocalDay,
  snapMinutesTo15,
} from "../lib/time";

export type CalendarViewDays = 1 | 3 | 7;

const START_HOUR = 0;
const END_HOUR = 24;
const TOTAL_HOURS = END_HOUR - START_HOUR;
const HOUR_HEIGHT = 60; // 1px = 1 minute => 15m snap = 15px!

interface CalendarCanvasProps {
  anchorDate: Date;
  viewDays: CalendarViewDays;
  onChangeAnchorDate: (d: Date) => void;
  onChangeViewDays: (v: CalendarViewDays) => void;
  blocks: TimeBlock[];
  externalEvents: ExternalCalendarEvent[];
  goals: Goal[];
  supportAreas: SupportArea[];
  onCreateBlockFromSlot: (start: Date, end: Date, task?: TaskItem) => void;
  onMoveOrResizeBlock: (block: TimeBlock, newStart: Date, newEnd: Date) => void;
  onSelectBlock: (block: TimeBlock) => void;
  onCompleteBlock: (block: TimeBlock) => void;
  onStrugglingBlock: (block: TimeBlock) => void;
  onOpenNewBlockModal: () => void;
  onOpenSeriesModal: () => void;
  onConflictBlocked?: (message: string) => void;
}

type DragInteraction =
  | {
      kind: "create";
      dayIdx: number;
      originMins: number;
      currentMins: number;
    }
  | {
      kind: "move";
      block: TimeBlock;
      originDayIdx: number;
      pointerOffsetMins: number;
      currentDayIdx: number;
      currentStartMins: number;
      durationMins: number;
    }
  | {
      kind: "resize";
      block: TimeBlock;
      dayIdx: number;
      startMins: number;
      currentEndMins: number;
    };

export function CalendarCanvas({
  anchorDate,
  viewDays,
  onChangeAnchorDate,
  onChangeViewDays,
  blocks,
  externalEvents,
  goals,
  supportAreas,
  onCreateBlockFromSlot,
  onMoveOrResizeBlock,
  onSelectBlock,
  onCompleteBlock,
  onStrugglingBlock,
  onOpenNewBlockModal,
  onOpenSeriesModal,
  onConflictBlocked,
}: CalendarCanvasProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const gridRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragInteraction | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 7 * HOUR_HEIGHT - 16;
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const days = useMemo(
    () => Array.from({ length: viewDays }, (_, i) => addDays(anchorDate, i)),
    [anchorDate, viewDays]
  );

  const goalMap = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);
  const areaMap = useMemo(() => new Map(supportAreas.map((a) => [a.id, a])), [supportAreas]);

  const minsFromY = (clientY: number): number => {
    const el = gridRef.current;
    if (!el) return START_HOUR * 60;
    const rect = el.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    const rawMins = START_HOUR * 60 + y;
    return Math.max(START_HOUR * 60, Math.min(END_HOUR * 60, snapMinutesTo15(rawMins)));
  };

  const dayIdxFromX = (clientX: number): number => {
    const el = gridRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width - 1, clientX - rect.left));
    return Math.min(days.length - 1, Math.floor((relX / rect.width) * days.length));
  };

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      if (drag.kind === "create") {
        setDrag({ ...drag, currentMins: minsFromY(e.clientY) });
      } else if (drag.kind === "move") {
        const dIdx = dayIdxFromX(e.clientX);
        const rawStart = minsFromY(e.clientY) - drag.pointerOffsetMins;
        const clamped = Math.max(
          START_HOUR * 60,
          Math.min(END_HOUR * 60 - drag.durationMins, snapMinutesTo15(rawStart))
        );
        setDrag({ ...drag, currentDayIdx: dIdx, currentStartMins: clamped });
      } else if (drag.kind === "resize") {
        const endM = Math.max(drag.startMins + 15, minsFromY(e.clientY));
        setDrag({ ...drag, currentEndMins: endM });
      }
    };

    const onUp = () => {
      if (drag.kind === "create") {
        const sM = Math.min(drag.originMins, drag.currentMins);
        const eM = Math.max(sM + 30, Math.max(drag.originMins, drag.currentMins));
        const d = days[drag.dayIdx];
        const sDate = new Date(d);
        sDate.setHours(Math.floor(sM / 60), sM % 60, 0, 0);
        const eDate = new Date(d);
        eDate.setHours(Math.floor(eM / 60), eM % 60, 0, 0);
        const conflict = findSlotConflict(sDate, eDate, blocks, externalEvents);
        if (conflict) {
          onConflictBlocked?.(conflict);
        } else {
          onCreateBlockFromSlot(sDate, eDate);
        }
      } else if (drag.kind === "move") {
        const d = days[drag.currentDayIdx];
        const sDate = new Date(d);
        sDate.setHours(Math.floor(drag.currentStartMins / 60), drag.currentStartMins % 60, 0, 0);
        const eDate = new Date(sDate.getTime() + drag.durationMins * 60_000);
        if (
          sDate.getTime() !== new Date(drag.block.start_time).getTime() ||
          eDate.getTime() !== new Date(drag.block.end_time).getTime()
        ) {
          const conflict = findSlotConflict(sDate, eDate, blocks, externalEvents, drag.block.id);
          if (conflict) {
            onConflictBlocked?.(conflict);
          } else {
            onMoveOrResizeBlock(drag.block, sDate, eDate);
          }
        }
      } else if (drag.kind === "resize") {
        const d = days[drag.dayIdx];
        const sDate = new Date(d);
        sDate.setHours(Math.floor(drag.startMins / 60), drag.startMins % 60, 0, 0);
        const eDate = new Date(d);
        eDate.setHours(Math.floor(drag.currentEndMins / 60), drag.currentEndMins % 60, 0, 0);
        if (eDate.getTime() !== new Date(drag.block.end_time).getTime()) {
          const conflict = findSlotConflict(sDate, eDate, blocks, externalEvents, drag.block.id);
          if (conflict) {
            onConflictBlocked?.(conflict);
          } else {
            onMoveOrResizeBlock(drag.block, sDate, eDate);
          }
        }
      }
      setDrag(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag, days, blocks, externalEvents]);

  const dragConflict = useMemo(() => {
    if (!drag) return null;
    if (drag.kind === "create") {
      const sM = Math.min(drag.originMins, drag.currentMins);
      const eM = Math.max(sM + 30, Math.max(drag.originMins, drag.currentMins));
      const d = days[drag.dayIdx];
      const sDate = new Date(d);
      sDate.setHours(Math.floor(sM / 60), sM % 60, 0, 0);
      const eDate = new Date(d);
      eDate.setHours(Math.floor(eM / 60), eM % 60, 0, 0);
      return findSlotConflict(sDate, eDate, blocks, externalEvents);
    }
    if (drag.kind === "move") {
      const d = days[drag.currentDayIdx];
      const sDate = new Date(d);
      sDate.setHours(Math.floor(drag.currentStartMins / 60), drag.currentStartMins % 60, 0, 0);
      const eDate = new Date(sDate.getTime() + drag.durationMins * 60_000);
      return findSlotConflict(sDate, eDate, blocks, externalEvents, drag.block.id);
    }
    if (drag.kind === "resize") {
      const d = days[drag.dayIdx];
      const sDate = new Date(d);
      sDate.setHours(Math.floor(drag.startMins / 60), drag.startMins % 60, 0, 0);
      const eDate = new Date(d);
      eDate.setHours(Math.floor(drag.currentEndMins / 60), drag.currentEndMins % 60, 0, 0);
      return findSlotConflict(sDate, eDate, blocks, externalEvents, drag.block.id);
    }
    return null;
  }, [drag, days, blocks, externalEvents]);

  const handleTaskDrop = (e: React.DragEvent, dayDate: Date) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData("application/x-spark-task");
    if (!raw) return;
    try {
      const task: TaskItem = JSON.parse(raw);
      const startMins = Math.min(END_HOUR * 60 - 15, minsFromY(e.clientY));
      const sDate = new Date(dayDate);
      sDate.setHours(Math.floor(startMins / 60), startMins % 60, 0, 0);
      const eDate = new Date(sDate.getTime() + Math.max(15, task.estimated_minutes) * 60_000);
      const conflict = findSlotConflict(sDate, eDate, blocks, externalEvents);
      if (conflict) {
        onConflictBlocked?.(conflict);
        return;
      }
      onCreateBlockFromSlot(sDate, eDate, task);
    } catch {
      // ignore invalid drop
    }
  };

  const currentMinsToday = now.getHours() * 60 + now.getMinutes();
  const showHorizon = currentMinsToday >= START_HOUR * 60 && currentMinsToday <= END_HOUR * 60;
  const horizonTop = currentMinsToday - START_HOUR * 60;

  return (
    <main
      data-tour="calendar-section"
      aria-label="Time-Blocking Calendar"
      className="flex-1 flex flex-col bg-spark-canvas min-w-0 h-full"
    >
      {/* Calendar Toolbar */}
      <div className="px-4 py-2.5 border-b border-spark-border flex flex-wrap items-center justify-between gap-2 bg-spark-canvas">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-spark-border overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeAnchorDate(addDays(anchorDate, -viewDays))}
              aria-label="Previous period"
              className="p-1.5 hover:bg-spark-subtle text-spark-ink border-r border-spark-border"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeAnchorDate(new Date())}
              className="px-3 py-1.5 text-xs font-semibold text-spark-ink hover:bg-spark-subtle"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => onChangeAnchorDate(addDays(anchorDate, viewDays))}
              aria-label="Next period"
              className="p-1.5 hover:bg-spark-subtle text-spark-ink border-l border-spark-border"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <span className="text-sm font-bold text-spark-ink ml-1">
            {days[0].toLocaleDateString(undefined, { month: "short", year: "numeric" })}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-spark-border p-0.5 bg-spark-rail">
            {([1, 3, 7] as CalendarViewDays[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangeViewDays(d)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                  viewDays === d
                    ? "bg-spark-canvas text-spark-ink shadow-sm"
                    : "text-spark-muted hover:text-spark-ink"
                }`}
              >
                {d}D
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenSeriesModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-spark-border hover:bg-spark-subtle px-2.5 py-1.5 text-xs font-semibold text-spark-ink"
          >
            <Repeat className="h-3.5 w-3.5 text-spark-muted" />
            <span className="hidden sm:inline">Recurring</span>
          </button>

          <button
            type="button"
            onClick={onOpenNewBlockModal}
            className="inline-flex items-center gap-1 rounded-md bg-spark-ink hover:opacity-90 px-3 py-1.5 text-xs font-medium text-spark-canvas"
          >
            <Plus className="h-3.5 w-3.5" />
            Time block
          </button>
        </div>
      </div>

      {/* Day Header Row */}
      <div className="flex border-b border-spark-border bg-spark-canvas shrink-0">
        <div className="w-14 shrink-0 border-r border-spark-border" />
        <div
          className="flex-1 grid"
          style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
        >
          {days.map((d) => {
            const isToday = isSameLocalDay(d, now);
            return (
              <div
                key={d.toISOString()}
                className="px-2 py-2 text-center border-r border-spark-border last:border-r-0"
              >
                <div className="text-[11px] font-medium text-spark-muted">{formatDayShort(d)}</div>
                <div
                  className={`mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                    isToday ? "bg-spark-ink text-spark-canvas" : "text-spark-ink"
                  }`}
                >
                  {d.getDate()}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Scrollable 15-min Snapping Grid */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto relative">
        <div className="flex" style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}>
          {/* Time axis */}
          <div className="w-14 shrink-0 border-r border-spark-border relative bg-spark-canvas select-none">
            {Array.from({ length: TOTAL_HOURS }, (_, idx) => {
              const hr = START_HOUR + idx;
              return (
                <div
                  key={hr}
                  style={{ top: idx === 0 ? 2 : idx * HOUR_HEIGHT }}
                  className={`absolute right-2 text-[11px] font-medium text-spark-muted ${
                    idx === 0 ? "" : "-translate-y-2"
                  }`}
                >
                  {String(hr).padStart(2, "0")}:00
                </div>
              );
            })}
            <div className="absolute right-2 bottom-0.5 text-[11px] font-medium text-spark-muted">
              24:00
            </div>
          </div>

          {/* Columns */}
          <div
            ref={gridRef}
            className="flex-1 grid relative select-none"
            style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
          >
            {days.map((dayDate, dayIdx) => {
              const isToday = isSameLocalDay(dayDate, now);

              const dayBlocks = blocks.filter((b) => isSameLocalDay(new Date(b.start_time), dayDate));
              const dayExternal = externalEvents.filter(
                (ev) => !ev.is_all_day && isSameLocalDay(new Date(ev.start_time), dayDate)
              );

              return (
                <div
                  key={dayDate.toISOString()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleTaskDrop(e, dayDate)}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || (e.target as HTMLElement).closest("[data-block-card]")) {
                      return;
                    }
                    const m = minsFromY(e.clientY);
                    setDrag({ kind: "create", dayIdx, originMins: m, currentMins: m + 30 });
                  }}
                  className="relative border-r border-spark-border last:border-r-0 h-full"
                >
                  {/* Hour & half-hour gridlines */}
                  {Array.from({ length: TOTAL_HOURS }, (_, idx) => (
                    <div
                      key={idx}
                      style={{ top: idx * HOUR_HEIGHT, height: HOUR_HEIGHT }}
                      className="absolute inset-x-0 border-t border-spark-border/60 pointer-events-none"
                    >
                      <div className="mt-[30px] border-t border-dashed border-spark-border/40" />
                    </div>
                  ))}

                  {/* Read-only Google Calendar / ICS busy events */}
                  {dayExternal.map((ev) => {
                    const s = new Date(ev.start_time);
                    const en = new Date(ev.end_time);
                    const startM = Math.max(START_HOUR * 60, s.getHours() * 60 + s.getMinutes());
                    const rawEndM = isSameLocalDay(s, en)
                      ? en.getHours() * 60 + en.getMinutes()
                      : 24 * 60;
                    const endM = Math.min(END_HOUR * 60, rawEndM);
                    if (endM <= startM) return null;
                    return (
                      <div
                        key={ev.id}
                        style={{
                          top: startM - START_HOUR * 60,
                          height: Math.max(18, endM - startM),
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onConflictBlocked?.(
                            `"${ev.title}" is a read-only synced event. Select an empty slot.`
                          );
                        }}
                        title={`Read-only synced event (${ev.source.toUpperCase()}): ${ev.title}`}
                        className="absolute left-1 right-1 rounded-md border border-spark-border gcal-busy-stripe px-2 py-0.5 text-[11px] text-spark-muted cursor-not-allowed z-10 overflow-hidden select-none"
                      >
                        <div className="flex items-center justify-between gap-1 font-medium truncate">
                          <span className="inline-flex items-center gap-1 truncate">
                            <CalendarIcon className="h-3 w-3 shrink-0 text-spark-muted" />
                            <span className="truncate">{ev.title}</span>
                          </span>
                          <Lock className="h-2.5 w-2.5 shrink-0 opacity-70" />
                        </div>
                      </div>
                    );
                  })}

                  {/* Create drag preview */}
                  {drag?.kind === "create" && drag.dayIdx === dayIdx && (
                    <div
                      style={{
                        top: Math.min(drag.originMins, drag.currentMins) - START_HOUR * 60,
                        height: Math.max(
                          30,
                          Math.abs(drag.currentMins - drag.originMins)
                        ),
                      }}
                      className={`absolute left-1 right-1 rounded-md border border-dashed z-30 px-2 py-1 text-xs font-medium pointer-events-none ${
                        dragConflict
                          ? "border-spark-friction bg-rose-500/15 text-spark-friction"
                          : "border-spark-accent bg-spark-accent/10 text-spark-accent"
                      }`}
                    >
                      {dragConflict ? "Occupied — choose empty slot" : "New time block"}
                    </div>
                  )}

                  {/* Move preview ghost on target column */}
                  {drag?.kind === "move" && drag.currentDayIdx === dayIdx && (
                    <div
                      style={{
                        top: drag.currentStartMins - START_HOUR * 60,
                        height: Math.max(15, drag.durationMins),
                      }}
                      className={`absolute left-1 right-1 rounded-md border z-30 px-2 py-1 text-xs font-medium pointer-events-none ${
                        dragConflict
                          ? "border-spark-friction bg-rose-500/15 text-spark-friction"
                          : "border-spark-accent bg-spark-accent/15 text-spark-accent"
                      }`}
                    >
                      {dragConflict ? `Blocked: ${drag.block.title}` : drag.block.title}
                    </div>
                  )}

                  {/* SPARK Time Blocks */}
                  {dayBlocks.map((block) => {
                    const s = new Date(block.start_time);
                    const en = new Date(block.end_time);
                    const startM = s.getHours() * 60 + s.getMinutes();
                    const rawEndM = isSameLocalDay(s, en)
                      ? en.getHours() * 60 + en.getMinutes()
                      : 24 * 60;
                    const endM =
                      drag?.kind === "resize" && drag.block.id === block.id
                        ? drag.currentEndMins
                        : rawEndM;
                    const top = Math.max(0, startM - START_HOUR * 60);
                    const height = Math.max(22, endM - startM);

                    const goal = block.goal_id ? goalMap.get(block.goal_id) : undefined;
                    const area = block.support_area_id
                      ? areaMap.get(block.support_area_id)
                      : undefined;
                    const accentColor = goal?.color_hex || area?.color_hex || "#475569";
                    const isDraggingThis = drag?.kind === "move" && drag.block.id === block.id;

                    const energyBadge =
                      block.energy_level === "HIGH"
                        ? "bg-zinc-900/10 text-spark-ink dark:bg-zinc-100/15 dark:text-zinc-100"
                        : block.energy_level === "MEDIUM"
                        ? "bg-amber-500/15 text-spark-caution"
                        : "bg-zinc-500/15 text-spark-muted";

                    return (
                      <div
                        key={block.id}
                        data-block-card="true"
                        tabIndex={0}
                        role="button"
                        aria-label={`${block.title}, ${formatTimeShort(s)} to ${formatTimeShort(en)}, ${block.state}`}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectBlock(block);
                          } else if (e.key.toLowerCase() === "c") {
                            e.preventDefault();
                            onCompleteBlock(block);
                          } else if (e.key.toLowerCase() === "s") {
                            e.preventDefault();
                            onStrugglingBlock(block);
                          }
                        }}
                        onPointerDown={(e) => {
                          if (
                            e.button !== 0 ||
                            (e.target as HTMLElement).closest("[data-block-action]")
                          ) {
                            return;
                          }
                          e.stopPropagation();
                          const clickM = minsFromY(e.clientY);
                          setDrag({
                            kind: "move",
                            block,
                            originDayIdx: dayIdx,
                            pointerOffsetMins: Math.max(0, clickM - startM),
                            currentDayIdx: dayIdx,
                            currentStartMins: startM,
                            durationMins: Math.max(15, endM - startM),
                          });
                        }}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest("[data-block-action]")) return;
                          onSelectBlock(block);
                        }}
                        style={{
                          top,
                          height,
                          backgroundColor:
                            block.state === "SKIPPED"
                              ? isDark
                                ? "rgba(190, 18, 60, 0.22)"
                                : "#FFF1F2"
                              : hexToPastelBg(
                                  accentColor,
                                  block.state === "COMPLETED"
                                    ? isDark
                                      ? 0.26
                                      : 0.16
                                    : isDark
                                    ? 0.19
                                    : 0.11
                                ),
                          borderLeft: `3.5px solid ${
                            block.state === "SKIPPED" ? "#BE123C" : accentColor
                          }`,
                          opacity: isDraggingThis ? 0.35 : 1,
                        }}
                        className="group absolute left-1 right-1 rounded-md border border-spark-border/70 px-2 py-1 text-left z-20 overflow-hidden cursor-grab active:cursor-grabbing transition-shadow hover:shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              {block.state === "COMPLETED" && (
                                <Check className="h-3 w-3 text-spark-healthy shrink-0" />
                              )}
                              {block.state === "SKIPPED" && (
                                <AlertTriangle className="h-3 w-3 text-spark-friction shrink-0" />
                              )}
                              {block.is_fallback && (
                                <Zap className="h-3 w-3 text-spark-caution shrink-0" />
                              )}
                              <span
                                className={`text-xs font-semibold truncate ${
                                  block.state === "SKIPPED"
                                    ? "line-through text-spark-friction"
                                    : "text-spark-ink"
                                }`}
                              >
                                {block.title}
                              </span>
                            </div>

                            {height >= 38 && (
                              <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-spark-muted">
                                <span>
                                  {formatTimeShort(s)}–{formatTimeShort(en)}
                                </span>
                                <span className={`px-1.5 py-0.2 rounded font-semibold ${energyBadge}`}>
                                  {block.energy_level}
                                </span>
                              </div>
                            )}
                            {height >= 58 && block.where_statement && (
                              <div className="text-[10px] text-spark-muted truncate mt-0.5">
                                {block.where_statement}
                              </div>
                            )}
                          </div>

                          {/* Quick inline complete & struggling/WOOP buttons */}
                          {block.state === "PLANNED" && (
                            <div
                              data-block-action="true"
                              className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition shrink-0"
                            >
                              <button
                                type="button"
                                onClick={() => onCompleteBlock(block)}
                                title="Mark completed (C)"
                                className="h-5 w-5 rounded bg-spark-canvas border border-emerald-400 text-spark-healthy hover:bg-emerald-50 dark:hover:bg-emerald-950/60 flex items-center justify-center"
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onStrugglingBlock(block)}
                                title="Struggling / Skip & WOOP Fallback (S)"
                                className="h-5 px-1.5 rounded bg-spark-canvas border border-amber-400 text-spark-caution hover:bg-amber-50 dark:hover:bg-amber-950/60 text-[10px] font-bold"
                              >
                                WOOP
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Bottom 15m resize handle */}
                        <div
                          data-block-action="true"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              kind: "resize",
                              block,
                              dayIdx,
                              startMins: startM,
                              currentEndMins: endM,
                            });
                          }}
                          title="Drag to resize in 15-minute increments"
                          className="absolute bottom-0 left-0 right-0 h-2 cursor-ns-resize hover:bg-black/10"
                        />
                      </div>
                    );
                  })}

                  {/* Live Horizon Marker (Swiss watch-hand signal red) */}
                  {isToday && showHorizon && (
                    <div
                      style={{ top: horizonTop }}
                      className="absolute left-0 right-0 z-30 pointer-events-none flex items-center"
                    >
                      <span className="h-2 w-2 -ml-1 rounded-full bg-red-600" />
                      <div className="flex-1 h-[1.5px] bg-red-600" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}
