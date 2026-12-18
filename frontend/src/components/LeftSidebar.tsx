import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import type {
  EnergyLevel,
  Goal,
  GoalTelemetry,
  Season,
  SupportArea,
  TaskItem,
} from "../types/spark";
import { GoalIcon } from "./GoalIcon";

interface LeftSidebarProps {
  season: Season;
  goals: Goal[];
  goalTelemetry: GoalTelemetry[];
  supportAreas: SupportArea[];
  tasks: TaskItem[];
  onOpenGoalWizard: () => void;
  onCreateTask: (payload: {
    title: string;
    goal_id?: string;
    support_area_id?: string;
    estimated_minutes: number;
    energy_level: EnergyLevel;
  }) => Promise<void>;
  onToggleTask: (task: TaskItem) => void;
  onDeleteTask: (taskId: string) => void;
  onScheduleTaskQuick: (task: TaskItem) => void;
}

export function LeftSidebar({
  season,
  goals,
  goalTelemetry,
  supportAreas,
  tasks,
  onOpenGoalWizard,
  onCreateTask,
  onToggleTask,
  onDeleteTask,
  onScheduleTaskQuick,
}: LeftSidebarProps) {
  const [supportOpen, setSupportOpen] = useState(true);
  const [addingFor, setAddingFor] = useState<{ type: "goal" | "support"; id: string } | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskMins, setNewTaskMins] = useState(60);
  const [newTaskEnergy, setNewTaskEnergy] = useState<EnergyLevel>("MEDIUM");

  const sprintPct = Math.min(
    100,
    Math.round((season.current_week_number / Math.max(1, season.total_weeks)) * 100)
  );

  const telByGoal = new Map(goalTelemetry.map((g) => [g.goal_id, g]));

  const submitQuickTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingFor || !newTaskTitle.trim()) return;
    await onCreateTask({
      title: newTaskTitle.trim(),
      goal_id: addingFor.type === "goal" ? addingFor.id : undefined,
      support_area_id: addingFor.type === "support" ? addingFor.id : undefined,
      estimated_minutes: newTaskMins,
      energy_level: newTaskEnergy,
    });
    setNewTaskTitle("");
    setAddingFor(null);
  };

  const renderTaskRow = (task: TaskItem, accentHex: string) => (
    <div
      key={task.id}
      draggable={!task.is_completed}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-spark-task", JSON.stringify(task));
        e.dataTransfer.effectAllowed = "copyMove";
      }}
      className="group flex items-center gap-2 rounded-lg border border-transparent hover:border-spark-border hover:bg-white px-2 py-1.5 text-xs transition cursor-grab active:cursor-grabbing"
    >
      <GripVertical className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
      <button
        type="button"
        onClick={() => onToggleTask(task)}
        aria-label={task.is_completed ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`}
        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition ${
          task.is_completed
            ? "bg-spark-healthy border-spark-healthy text-white"
            : "border-slate-300 bg-white hover:border-spark-accent"
        }`}
      >
        {task.is_completed && <Check className="h-3 w-3" />}
      </button>
      <span
        className={`flex-1 truncate ${
          task.is_completed ? "line-through text-slate-400" : "text-spark-ink font-medium"
        }`}
        title={task.title}
      >
        {task.title}
      </span>
      <span
        className="text-[11px] font-medium text-spark-muted shrink-0 px-1.5 py-0.5 rounded bg-slate-100"
        style={{ borderLeft: `2px solid ${accentHex}` }}
      >
        {task.estimated_minutes}m
      </span>
      {!task.is_completed && (
        <button
          type="button"
          onClick={() => onScheduleTaskQuick(task)}
          title="Schedule on next open slot"
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] font-semibold text-spark-accent hover:underline shrink-0"
        >
          Block
        </button>
      )}
      <button
        type="button"
        onClick={() => onDeleteTask(task.id)}
        aria-label={`Delete task ${task.title}`}
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-spark-friction shrink-0"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  return (
    <aside
      aria-label="Strategic Horizon"
      className="w-full lg:w-[292px] shrink-0 bg-spark-rail border-r border-spark-border flex flex-col h-full overflow-y-auto"
    >
      {/* Season Header */}
      <div className="p-4 border-b border-spark-border bg-white">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-spark-accent">
            Week {season.current_week_number} of {season.total_weeks}
          </span>
          <span className="text-xs text-spark-muted">{sprintPct}% elapsed</span>
        </div>
        <h2 className="font-display text-base font-semibold text-spark-ink mt-1 truncate">
          {season.title}
        </h2>
        <div
          className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={sprintPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full bg-spark-accent rounded-full transition-all"
            style={{ width: `${sprintPct}%` }}
          />
        </div>
      </div>

      {/* Pinned Season Goals (3-5) */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-spark-ink">Season Goals ({goals.length}/5)</h3>
            <p className="text-xs text-spark-muted">Pinned strategic horizon</p>
          </div>
          <button
            type="button"
            onClick={onOpenGoalWizard}
            className="inline-flex items-center gap-1 rounded-lg bg-spark-accent hover:bg-blue-800 text-white text-xs font-semibold px-2.5 py-1.5 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Goal
          </button>
        </div>

        {goals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center space-y-2">
            <p className="text-xs text-spark-muted">
              Pin 3 to 5 approach-framed goals for this 12-week Season.
            </p>
            <button
              type="button"
              onClick={onOpenGoalWizard}
              className="text-xs font-semibold text-spark-accent hover:underline"
            >
              Launch SPARK Goal Wizard
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {goals.map((goal) => {
              const tel = telByGoal.get(goal.id);
              const done = (tel?.completed_blocks ?? 0) + (tel?.fallback_completed_blocks ?? 0);
              const target = goal.target_weekly_blocks;
              const pct = Math.min(100, Math.round((done / Math.max(1, target)) * 100));
              const goalTasks = tasks.filter((t) => t.goal_id === goal.id);

              return (
                <div
                  key={goal.id}
                  className="rounded-xl border border-spark-border bg-white p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-6 w-6 rounded-md flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${goal.color_hex}18` }}
                      >
                        <GoalIcon slug={goal.icon_slug} className="h-3.5 w-3.5" color={goal.color_hex} />
                      </span>
                      <span className="text-xs font-bold text-spark-ink truncate">
                        {goal.title}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-spark-muted shrink-0">
                      {done}/{target} blks
                    </span>
                  </div>

                  <p className="text-[11px] text-spark-muted leading-snug line-clamp-2">
                    {goal.approach_statement}
                  </p>

                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: goal.color_hex }}
                    />
                  </div>

                  {/* Nested Task Backlog */}
                  <div className="pt-1 space-y-0.5">
                    {goalTasks.map((t) => renderTaskRow(t, goal.color_hex))}

                    {addingFor?.type === "goal" && addingFor.id === goal.id ? (
                      <form onSubmit={submitQuickTask} className="pt-1.5 space-y-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={newTaskTitle}
                          onChange={(e) => setNewTaskTitle(e.target.value)}
                          placeholder="Task title (drag onto calendar)"
                          className="w-full rounded border border-spark-border px-2 py-1 text-xs"
                        />
                        <div className="flex items-center gap-1.5">
                          <select
                            value={newTaskMins}
                            onChange={(e) => setNewTaskMins(Number(e.target.value))}
                            className="rounded border border-spark-border px-1.5 py-1 text-[11px]"
                          >
                            <option value={15}>15m</option>
                            <option value={30}>30m</option>
                            <option value={45}>45m</option>
                            <option value={60}>60m</option>
                            <option value={90}>90m</option>
                          </select>
                          <select
                            value={newTaskEnergy}
                            onChange={(e) => setNewTaskEnergy(e.target.value as EnergyLevel)}
                            className="rounded border border-spark-border px-1.5 py-1 text-[11px]"
                          >
                            <option value="HIGH">High</option>
                            <option value="MEDIUM">Medium</option>
                            <option value="LOW">Low</option>
                          </select>
                          <button
                            type="submit"
                            className="ml-auto rounded bg-spark-accent text-white px-2 py-1 text-[11px] font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddingFor(null)}
                            className="text-[11px] text-spark-muted px-1"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingFor({ type: "goal", id: goal.id });
                          setNewTaskMins(goal.default_block_duration_mins);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-spark-muted hover:text-spark-accent pt-1"
                      >
                        <Plus className="h-3 w-3" /> Add task
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Support Areas Accordion (FR-04 isolated from Goal Consistency) */}
      <div className="px-4 pb-6 pt-1 space-y-2">
        <button
          type="button"
          onClick={() => setSupportOpen((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-bold text-spark-muted hover:text-spark-ink py-1"
        >
          <span>Support Areas (Non-Goal Ops)</span>
          {supportOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>

        {supportOpen && (
          <div className="space-y-2">
            {supportAreas.map((area) => {
              const areaTasks = tasks.filter((t) => t.support_area_id === area.id);
              return (
                <div
                  key={area.id}
                  className="rounded-lg border border-spark-border bg-white/80 p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-spark-ink">
                      <GoalIcon slug={area.icon_slug} className="h-3.5 w-3.5" color={area.color_hex} />
                      <span>{area.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddingFor({ type: "support", id: area.id })}
                      aria-label={`Add task to ${area.name}`}
                      className="text-spark-muted hover:text-spark-accent"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {areaTasks.map((t) => renderTaskRow(t, area.color_hex))}

                  {addingFor?.type === "support" && addingFor.id === area.id && (
                    <form onSubmit={submitQuickTask} className="pt-1 space-y-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder="Operational task..."
                        className="w-full rounded border border-spark-border px-2 py-1 text-xs"
                      />
                      <div className="flex items-center gap-1.5">
                        <select
                          value={newTaskMins}
                          onChange={(e) => setNewTaskMins(Number(e.target.value))}
                          className="rounded border border-spark-border px-1.5 py-1 text-[11px]"
                        >
                          <option value={15}>15m</option>
                          <option value={30}>30m</option>
                          <option value={45}>45m</option>
                          <option value={60}>60m</option>
                        </select>
                        <button
                          type="submit"
                          className="ml-auto rounded bg-spark-accent text-white px-2 py-1 text-[11px] font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingFor(null)}
                          className="text-[11px] text-spark-muted"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
