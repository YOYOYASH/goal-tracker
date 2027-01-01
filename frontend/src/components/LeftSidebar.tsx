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

const DEFAULT_SUPPORT_DESCRIPTIONS: Record<string, string> = {
  Inbox: "Quick captures, one-off errands, or unsorted to-dos you haven't placed yet.",
  "Operational Admin":
    "Paying bills, replying to emails, renewing documents, or routine work maintenance.",
  "Personal Maintenance": "Grocery runs, house chores, laundry, or general appointments.",
};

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
      className="group flex items-center gap-2 rounded-md hover:bg-spark-canvas px-1.5 py-1 text-xs transition cursor-grab active:cursor-grabbing"
    >
      <GripVertical className="h-3 w-3 text-spark-muted/60 shrink-0" aria-hidden="true" />
      <button
        type="button"
        onClick={() => onToggleTask(task)}
        aria-label={task.is_completed ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`}
        className={`h-3.5 w-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition ${
          task.is_completed
            ? "bg-spark-healthy border-spark-healthy text-white"
            : "border-spark-border bg-spark-canvas hover:border-spark-ink"
        }`}
      >
        {task.is_completed && <Check className="h-2.5 w-2.5" />}
      </button>
      <span
        className={`flex-1 truncate ${
          task.is_completed ? "line-through text-spark-muted" : "text-spark-ink"
        }`}
        title={task.title}
      >
        {task.title}
      </span>
      <span
        className="text-[11px] font-medium text-spark-muted shrink-0 pl-1.5 border-l-2"
        style={{ borderLeftColor: accentHex }}
      >
        {task.estimated_minutes}m
      </span>
      {!task.is_completed && (
        <button
          type="button"
          onClick={() => onScheduleTaskQuick(task)}
          title="Add to next open calendar slot"
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] font-medium text-spark-accent hover:underline shrink-0"
        >
          Schedule
        </button>
      )}
      <button
        type="button"
        onClick={() => onDeleteTask(task.id)}
        aria-label={`Delete task ${task.title}`}
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-spark-muted hover:text-spark-friction shrink-0"
      >
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );

  return (
    <aside
      aria-label="Goals and Tasks"
      className="w-full lg:w-[292px] shrink-0 bg-spark-rail border-r border-spark-border flex flex-col h-full overflow-y-auto"
    >
      {/* Season Header */}
      <div className="px-4 py-3.5 border-b border-spark-border">
        <div className="flex items-center justify-between text-xs text-spark-muted">
          <span className="font-medium text-spark-ink">
            Week {season.current_week_number} of {season.total_weeks}
          </span>
          <span>{sprintPct}%</span>
        </div>
        <h2 className="font-display text-sm font-semibold tracking-tight text-spark-ink mt-1 truncate">
          {season.title}
        </h2>
        <div
          className="mt-2.5 h-1 w-full bg-spark-subtle rounded-full overflow-hidden"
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
      <div data-tour="goals-section" className="border-b border-spark-border">
        <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-spark-ink">
              My goals ({goals.length}/5)
            </h3>
          </div>
          <button
            type="button"
            onClick={onOpenGoalWizard}
            className="inline-flex items-center gap-1 rounded-md bg-spark-ink hover:opacity-90 text-spark-canvas text-xs font-medium px-2.5 py-1 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            Add goal
          </button>
        </div>

        {goals.length === 0 ? (
          <div className="mx-4 mb-4 rounded-lg border border-dashed border-spark-border bg-spark-canvas/60 p-4 text-center space-y-2">
            <p className="text-xs text-spark-muted">
              Add 3 to 5 clear goals for this 12-week plan.
            </p>
            <button
              type="button"
              onClick={onOpenGoalWizard}
              className="text-xs font-semibold text-spark-accent hover:underline"
            >
              Create your first goal
            </button>
          </div>
        ) : (
          <div className="divide-y divide-spark-border">
            {goals.map((goal) => {
              const tel = telByGoal.get(goal.id);
              const done = (tel?.completed_blocks ?? 0) + (tel?.fallback_completed_blocks ?? 0);
              const target = goal.target_weekly_blocks;
              const pct = Math.min(100, Math.round((done / Math.max(1, target)) * 100));
              const goalTasks = tasks.filter((t) => t.goal_id === goal.id);

              return (
                <div key={goal.id} className="px-4 py-3 space-y-2 hover:bg-spark-canvas/50 transition">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: goal.color_hex }}
                      />
                      <span className="text-xs font-semibold text-spark-ink truncate">
                        {goal.title}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-spark-muted shrink-0">
                      {done}/{target}
                    </span>
                  </div>

                  <p className="text-[11px] text-spark-muted leading-snug line-clamp-2 pl-4">
                    {goal.approach_statement}
                  </p>

                  <div className="pl-4">
                    <div className="h-1 w-full bg-spark-subtle rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: goal.color_hex }}
                      />
                    </div>
                  </div>

                  {/* Nested Task Backlog */}
                  <div className="pl-2.5 pt-0.5 space-y-0.5">
                    {goalTasks.map((t) => renderTaskRow(t, goal.color_hex))}

                    {addingFor?.type === "goal" && addingFor.id === goal.id ? (
                      <form onSubmit={submitQuickTask} className="pt-1.5 space-y-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={newTaskTitle}
                          onChange={(e) => setNewTaskTitle(e.target.value)}
                          placeholder="Task name (drag onto calendar)"
                          className="w-full rounded-md border border-spark-border bg-spark-canvas px-2 py-1 text-xs"
                        />
                        <div className="flex items-center gap-1.5">
                          <select
                            value={newTaskMins}
                            onChange={(e) => setNewTaskMins(Number(e.target.value))}
                            className="rounded-md border border-spark-border bg-spark-canvas px-1.5 py-1 text-[11px]"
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
                            className="rounded-md border border-spark-border bg-spark-canvas px-1.5 py-1 text-[11px]"
                          >
                            <option value="HIGH">High focus</option>
                            <option value="MEDIUM">Medium focus</option>
                            <option value="LOW">Low focus</option>
                          </select>
                          <button
                            type="submit"
                            className="ml-auto rounded-md bg-spark-ink text-spark-canvas px-2 py-1 text-[11px] font-medium"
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
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-spark-muted hover:text-spark-ink pt-0.5 pl-1"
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

      {/* Everyday Tasks Accordion */}
      <div data-tour="support-section" className="px-4 py-3 space-y-2">
        <button
          type="button"
          onClick={() => setSupportOpen((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-semibold text-spark-muted hover:text-spark-ink py-0.5"
        >
          <span>Everyday tasks</span>
          {supportOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>

        {supportOpen && (
          <div className="space-y-3 pt-1">
            {supportAreas.map((area) => {
              const areaTasks = tasks.filter((t) => t.support_area_id === area.id);
              const desc = area.description || DEFAULT_SUPPORT_DESCRIPTIONS[area.name];
              return (
                <div key={area.id} className="space-y-1">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-spark-ink">
                      <GoalIcon slug={area.icon_slug} className="h-3.5 w-3.5" color={area.color_hex} />
                      <span>{area.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddingFor({ type: "support", id: area.id })}
                      aria-label={`Add task to ${area.name}`}
                      className="text-spark-muted hover:text-spark-ink"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {desc && (
                    <p className="px-1 pl-6 text-[11px] text-spark-muted leading-snug">{desc}</p>
                  )}

                  {areaTasks.map((t) => renderTaskRow(t, area.color_hex))}

                  {addingFor?.type === "support" && addingFor.id === area.id && (
                    <form onSubmit={submitQuickTask} className="pt-1 space-y-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder="Add a quick task..."
                        className="w-full rounded-md border border-spark-border bg-spark-canvas px-2 py-1 text-xs"
                      />
                      <div className="flex items-center gap-1.5">
                        <select
                          value={newTaskMins}
                          onChange={(e) => setNewTaskMins(Number(e.target.value))}
                          className="rounded-md border border-spark-border bg-spark-canvas px-1.5 py-1 text-[11px]"
                        >
                          <option value={15}>15m</option>
                          <option value={30}>30m</option>
                          <option value={45}>45m</option>
                          <option value={60}>60m</option>
                        </select>
                        <button
                          type="submit"
                          className="ml-auto rounded-md bg-spark-ink text-spark-canvas px-2 py-1 text-[11px] font-medium"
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
