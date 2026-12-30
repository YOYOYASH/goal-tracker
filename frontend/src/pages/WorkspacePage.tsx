import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  LogOut,
  RefreshCw,
  Settings,
  Share2,
  Target,
  WifiOff,
} from "lucide-react";
import { CalendarCanvas, type CalendarViewDays } from "../components/CalendarCanvas";
import { GoalWizardModal } from "../components/GoalWizardModal";
import { LeftSidebar } from "../components/LeftSidebar";
import { OnboardingTour } from "../components/OnboardingTour";
import { RightSidebar } from "../components/RightSidebar";
import { SeasonCreateModal } from "../components/SeasonCreateModal";
import { SparkLogo } from "../components/SparkLogo";
import { ThemeToggle } from "../components/ThemeToggle";
import { TimeBlockModal } from "../components/TimeBlockModal";
import { BlockSeriesModal } from "../components/BlockSeriesModal";
import { WoopFallbackModal } from "../components/WoopFallbackModal";
import {
  clearTourPendingForUser,
  isTourPendingForUser,
  useAuth,
} from "../context/AuthContext";
import { ApiError, apiFetch } from "../lib/api";
import { enqueueMutation } from "../lib/offlineQueue";
import { addDays, findNextEmptySlot, getMondayOfWeek } from "../lib/time";
import type {
  BlockSeries,
  BlockState,
  BuddyReaction,
  EnergyLevel,
  ExternalCalendarEvent,
  Goal,
  IntegrationSettings,
  Season,
  SupportArea,
  TaskItem,
  TelemetrySummary,
  TimeBlock,
} from "../types/spark";

export function WorkspacePage() {
  const { user, logout } = useAuth();
  const [, navigate] = useLocation();
  const qc = useQueryClient();

  const [anchorDate, setAnchorDate] = useState<Date>(() => getMondayOfWeek(new Date()));
  const [viewDays, setViewDays] = useState<CalendarViewDays>(() =>
    typeof window !== "undefined" && window.innerWidth < 768 ? 1 : 7
  );
  const [mobileTab, setMobileTab] = useState<"goals" | "calendar" | "coach">("calendar");

  const [goalWizardOpen, setGoalWizardOpen] = useState(false);
  const [seasonModalOpen, setSeasonModalOpen] = useState(false);
  const [seriesModalOpen, setSeriesModalOpen] = useState(false);

  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [selectedBlock, setSelectedBlock] = useState<TimeBlock | null>(null);
  const [draftRange, setDraftRange] = useState<{
    start: Date;
    end: Date;
    title?: string;
    goalId?: string;
    supportAreaId?: string;
    energy?: EnergyLevel;
    taskId?: string;
  } | null>(null);

  const [woopBlock, setWoopBlock] = useState<TimeBlock | null>(null);
  const [woopOpen, setWoopOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [syncingGcal, setSyncingGcal] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    const onOff = () => setOffline(true);
    const onOn = () => setOffline(false);
    window.addEventListener("offline", onOff);
    window.addEventListener("online", onOn);
    return () => {
      window.removeEventListener("offline", onOff);
      window.removeEventListener("online", onOn);
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const rangeStart = useMemo(() => {
    const d = addDays(anchorDate, -2);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }, [anchorDate]);

  const rangeEnd = useMemo(() => {
    const d = addDays(anchorDate, viewDays + 3);
    d.setHours(23, 59, 59, 999);
    return d.toISOString();
  }, [anchorDate, viewDays]);

  const seasonsQuery = useQuery({
    queryKey: ["seasons"],
    queryFn: () => apiFetch<Season[]>("/seasons"),
  });

  const activeSeason = useMemo(
    () => seasonsQuery.data?.find((s) => s.is_active) || seasonsQuery.data?.[0] || null,
    [seasonsQuery.data]
  );

  useEffect(() => {
    if (user && activeSeason && isTourPendingForUser(user.id)) {
      setTourOpen(true);
    }
  }, [user, activeSeason]);

  const goalsQuery = useQuery({
    queryKey: ["goals", activeSeason?.id],
    enabled: Boolean(activeSeason?.id),
    queryFn: () => apiFetch<Goal[]>(`/seasons/${activeSeason!.id}/goals`),
  });

  const supportAreasQuery = useQuery({
    queryKey: ["support-areas"],
    queryFn: () => apiFetch<SupportArea[]>("/support-areas"),
  });

  const tasksQuery = useQuery({
    queryKey: ["tasks"],
    queryFn: () => apiFetch<TaskItem[]>("/tasks"),
  });

  const seriesQuery = useQuery({
    queryKey: ["block-series"],
    queryFn: () => apiFetch<BlockSeries[]>("/block-series"),
  });

  const blocksQuery = useQuery({
    queryKey: ["time-blocks", rangeStart, rangeEnd],
    queryFn: () =>
      apiFetch<TimeBlock[]>(
        `/time-blocks?start=${encodeURIComponent(rangeStart)}&end=${encodeURIComponent(rangeEnd)}`
      ),
  });

  const externalEventsQuery = useQuery({
    queryKey: ["external-events", rangeStart, rangeEnd],
    queryFn: () =>
      apiFetch<ExternalCalendarEvent[]>(
        `/external-events?start=${encodeURIComponent(rangeStart)}&end=${encodeURIComponent(
          rangeEnd
        )}`
      ),
  });

  const telemetryQuery = useQuery({
    queryKey: ["telemetry", activeSeason?.id],
    enabled: Boolean(activeSeason?.id),
    queryFn: () => apiFetch<TelemetrySummary>(`/telemetry/weekly?season_id=${activeSeason!.id}`),
  });

  const reactionsQuery = useQuery({
    queryKey: ["reactions", activeSeason?.id],
    enabled: Boolean(activeSeason?.id),
    queryFn: () => apiFetch<BuddyReaction[]>(`/seasons/${activeSeason!.id}/reactions`),
  });

  const settingsQuery = useQuery({
    queryKey: ["integration-settings"],
    queryFn: () => apiFetch<IntegrationSettings>("/integrations/settings"),
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["time-blocks"] });
    void qc.invalidateQueries({ queryKey: ["telemetry"] });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
  };

  const handleCreateTask = async (payload: {
    title: string;
    goal_id?: string;
    support_area_id?: string;
    estimated_minutes: number;
    energy_level: EnergyLevel;
  }) => {
    await apiFetch<TaskItem>("/tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
  };

  const handleToggleTask = async (task: TaskItem) => {
    await apiFetch(`/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_completed: !task.is_completed }),
    });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
  };

  const handleDeleteTask = async (taskId: string) => {
    await apiFetch(`/tasks/${taskId}`, { method: "DELETE" });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
  };

  const handleCreateBlockFromSlot = (start: Date, end: Date, task?: TaskItem) => {
    if (task) {
      // Drop from backlog: optimistic instant block creation (<50ms UI feel!)
      const tempId = `temp-${Date.now()}`;
      const optimistic: TimeBlock = {
        id: tempId,
        task_id: task.id,
        goal_id: task.goal_id,
        support_area_id: task.support_area_id,
        series_id: null,
        title: task.title,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        energy_level: task.energy_level,
        state: "PLANNED",
        is_fallback: false,
        fallback_roadblock_id: null,
        original_duration_mins: null,
        skip_reason: null,
        skip_notes: null,
        where_statement: "",
        what_statement: task.title,
        gcal_event_id: null,
        last_synced_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      qc.setQueryData<TimeBlock[]>(["time-blocks", rangeStart, rangeEnd], (old = []) => [
        ...old,
        optimistic,
      ]);

      void (async () => {
        try {
          await apiFetch<TimeBlock>("/time-blocks", {
            method: "POST",
            body: JSON.stringify({
              title: task.title,
              task_id: task.id,
              goal_id: task.goal_id,
              support_area_id: task.support_area_id,
              start_time: start.toISOString(),
              end_time: end.toISOString(),
              energy_level: task.energy_level,
              what_statement: task.title,
            }),
          });
          invalidateAll();
        } catch (err) {
          if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
            invalidateAll();
            showToast(err.message);
            return;
          }
          enqueueMutation({
            method: "POST",
            path: "/time-blocks",
            body: {
              title: task.title,
              task_id: task.id,
              goal_id: task.goal_id,
              support_area_id: task.support_area_id,
              start_time: start.toISOString(),
              end_time: end.toISOString(),
              energy_level: task.energy_level,
              what_statement: task.title,
            },
          });
          showToast("Saved locally — will sync when online.");
        }
      })();
      return;
    }

    setSelectedBlock(null);
    setDraftRange({ start, end });
    setBlockModalOpen(true);
  };

  const handleMoveOrResizeBlock = (block: TimeBlock, newStart: Date, newEnd: Date) => {
    const startIso = newStart.toISOString();
    const endIso = newEnd.toISOString();
    qc.setQueryData<TimeBlock[]>(["time-blocks", rangeStart, rangeEnd], (old = []) =>
      old.map((b) => (b.id === block.id ? { ...b, start_time: startIso, end_time: endIso } : b))
    );

    void (async () => {
      try {
        await apiFetch(`/time-blocks/${block.id}`, {
          method: "PATCH",
          body: JSON.stringify({ start_time: startIso, end_time: endIso }),
        });
        invalidateAll();
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          invalidateAll();
          showToast(err.message);
          return;
        }
        enqueueMutation({
          method: "PATCH",
          path: `/time-blocks/${block.id}`,
          body: { start_time: startIso, end_time: endIso },
        });
        showToast("Updated offline — queued for sync.");
      }
    })();
  };

  const handleSaveBlockModal = async (payload: {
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
  }) => {
    if (payload.id) {
      await apiFetch(`/time-blocks/${payload.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    } else {
      await apiFetch("/time-blocks", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    invalidateAll();
  };

  const handleDeleteBlock = async (id: string) => {
    await apiFetch(`/time-blocks/${id}`, { method: "DELETE" });
    invalidateAll();
  };

  const handleCompleteBlock = (block: TimeBlock) => {
    qc.setQueryData<TimeBlock[]>(["time-blocks", rangeStart, rangeEnd], (old = []) =>
      old.map((b) => (b.id === block.id ? { ...b, state: "COMPLETED" } : b))
    );
    void (async () => {
      try {
        await apiFetch(`/time-blocks/${block.id}`, {
          method: "PATCH",
          body: JSON.stringify({ state: "COMPLETED" }),
        });
        invalidateAll();
        showToast("Block completed — Consistency Score updated.");
      } catch {
        enqueueMutation({
          method: "PATCH",
          path: `/time-blocks/${block.id}`,
          body: { state: "COMPLETED" },
        });
        showToast("Completion saved offline.");
      }
    })();
  };

  const handleShareQuickCopy = async () => {
    if (!activeSeason) return;
    let token = activeSeason.share_token;
    if (!token || !activeSeason.share_enabled) {
      const updated = await apiFetch<Season>(`/seasons/${activeSeason.id}/share?enable=true`, {
        method: "POST",
      });
      token = updated.share_token;
      void qc.invalidateQueries({ queryKey: ["seasons"] });
    }
    if (token) {
      const url = `${window.location.origin}/share/${token}`;
      await navigator.clipboard.writeText(url);
      showToast("Accountability share link copied to clipboard.");
    }
  };

  const handleGcalSync = async () => {
    setSyncingGcal(true);
    try {
      const res = await apiFetch<{
        pushed_blocks: number;
        pulled_block_updates: number;
        pulled_block_deletions: number;
        overlay_events_synced: number;
      }>("/integrations/gcal/sync", { method: "POST" });
      void qc.invalidateQueries({ queryKey: ["external-events"] });
      void qc.invalidateQueries({ queryKey: ["time-blocks"] });
      void qc.invalidateQueries({ queryKey: ["telemetry"] });
      showToast(
        `Calendar synced (${res.pushed_blocks} pushed, ${res.pulled_block_updates} updated, ${res.pulled_block_deletions} deleted, ${res.overlay_events_synced} overlay).`
      );
    } catch {
      navigate("/settings");
    } finally {
      setSyncingGcal(false);
    }
  };

  const isSunday = new Date().getDay() === 0;
  const gcalActive = Boolean(
    settingsQuery.data?.gcal_connected || settingsQuery.data?.gcal_ics_url
  );

  return (
    <div className="h-screen flex flex-col bg-spark-canvas overflow-hidden">
      {/* Top Navigation Bar */}
      <header className="h-12 shrink-0 border-b border-spark-border bg-spark-canvas px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <SparkLogo className="h-6 w-6 shrink-0" />
          <span className="font-display font-bold text-sm text-spark-ink tracking-tight">SPARK</span>

          {activeSeason && (
            <span className="hidden md:inline-flex items-center border-l border-spark-border pl-3 text-xs font-medium text-spark-muted truncate">
              {activeSeason.title} · Wk {activeSeason.current_week_number}/{activeSeason.total_weeks}
            </span>
          )}

          {telemetryQuery.data && (
            <span
              className={`hidden sm:inline-flex items-center gap-1 text-xs font-semibold border-l border-spark-border pl-3 ${
                telemetryQuery.data.consistency_score >= 80
                  ? "text-spark-healthy"
                  : "text-spark-caution"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {telemetryQuery.data.consistency_score.toFixed(0)}%
            </span>
          )}

          {offline && (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-spark-caution">
              <WifiOff className="h-3 w-3" /> Offline queue
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleGcalSync}
            disabled={syncingGcal}
            title={gcalActive ? "Sync Google Calendar / ICS" : "Connect Google Calendar in Settings"}
            className="inline-flex items-center gap-1.5 rounded-md border border-spark-border hover:bg-spark-subtle px-2.5 py-1.5 text-xs font-medium text-spark-ink"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingGcal ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">{gcalActive ? "Sync GCal" : "Connect GCal"}</span>
          </button>

          {activeSeason && (
            <div data-tour="review-section" className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleShareQuickCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-spark-border hover:bg-spark-subtle px-2.5 py-1.5 text-xs font-medium text-spark-ink"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Buddy link</span>
              </button>

              <button
                type="button"
                onClick={() => navigate("/review")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  isSunday
                    ? "bg-spark-accent text-white hover:opacity-90"
                    : "bg-spark-ink text-spark-canvas hover:opacity-90"
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sunday review</span>
              </button>
            </div>
          )}

          {activeSeason && (
            <button
              type="button"
              onClick={() => setTourOpen(true)}
              aria-label="Take guided tour"
              title="Take guided tour"
              className="p-1.5 rounded-md border border-spark-border bg-spark-canvas hover:bg-spark-subtle text-spark-muted hover:text-spark-ink"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          )}

          <ThemeToggle className="p-1.5 rounded-md" />

          <button
            type="button"
            onClick={() => navigate("/settings")}
            aria-label="Settings and Data Exports"
            className="p-1.5 rounded-md border border-spark-border hover:bg-spark-subtle text-spark-ink"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={logout}
            aria-label="Sign out"
            title={`Signed in as ${user?.email}`}
            className="p-1.5 rounded-md border border-spark-border hover:bg-rose-500/10 text-spark-muted hover:text-spark-friction"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* In-app Sunday Review nudge banner */}
      {isSunday && activeSeason && (
        <div className="bg-spark-rail border-b border-spark-border px-4 py-1.5 flex items-center justify-between text-xs text-spark-ink">
          <span>
            <strong>Sunday Review Reminder:</strong> Close out Week {activeSeason.current_week_number} with your 5-step audit and Calendar Cleanse.
          </span>
          <button
            type="button"
            onClick={() => navigate("/review")}
            className="font-bold text-spark-accent hover:underline"
          >
            Open Review
          </button>
        </div>
      )}

      {/* Main Content */}
      {seasonsQuery.isLoading ? (
        <div className="flex-1 flex items-center justify-center text-sm text-spark-muted">
          Loading your 12-week Season workspace...
        </div>
      ) : !activeSeason ? (
        <div className="flex-1 flex items-center justify-center p-6 bg-spark-rail">
          <div className="max-w-md w-full bg-spark-canvas rounded-2xl border border-spark-border p-8 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-spark-accent flex items-center justify-center">
              <Target className="h-6 w-6" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-spark-ink">
              Start your first 12-week Season
            </h1>
            <p className="text-sm text-spark-muted">
              SPARK replaces vague yearly resolutions with focused 12-week execution sprints and 3 to 5 pinned goals.
            </p>
            <button
              type="button"
              onClick={() => setSeasonModalOpen(true)}
              className="w-full rounded-lg bg-spark-accent hover:bg-blue-800 text-white font-semibold py-2.5 text-sm"
            >
              Create 12-Week Season
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className={`${mobileTab === "goals" ? "flex w-full lg:w-auto" : "hidden"} lg:flex h-full`}>
            <LeftSidebar
              season={activeSeason}
              goals={goalsQuery.data || []}
              goalTelemetry={telemetryQuery.data?.goals || []}
              supportAreas={supportAreasQuery.data || []}
              tasks={tasksQuery.data || []}
              onOpenGoalWizard={() => setGoalWizardOpen(true)}
              onCreateTask={handleCreateTask}
              onToggleTask={handleToggleTask}
              onDeleteTask={handleDeleteTask}
              onScheduleTaskQuick={(task) => {
                const { start, end } = findNextEmptySlot(
                  task.estimated_minutes,
                  blocksQuery.data || [],
                  externalEventsQuery.data || []
                );
                setSelectedBlock(null);
                setDraftRange({
                  start,
                  end,
                  title: task.title,
                  goalId: task.goal_id || undefined,
                  supportAreaId: task.support_area_id || undefined,
                  energy: task.energy_level,
                  taskId: task.id,
                });
                setBlockModalOpen(true);
              }}
            />
          </div>

          <div className={`${mobileTab === "calendar" ? "flex flex-1" : "hidden"} lg:flex lg:flex-1 min-w-0 h-full`}>
            <CalendarCanvas
              anchorDate={anchorDate}
              viewDays={viewDays}
              onChangeAnchorDate={setAnchorDate}
              onChangeViewDays={setViewDays}
              blocks={blocksQuery.data || []}
              externalEvents={externalEventsQuery.data || []}
              goals={goalsQuery.data || []}
              supportAreas={supportAreasQuery.data || []}
              onCreateBlockFromSlot={handleCreateBlockFromSlot}
              onMoveOrResizeBlock={handleMoveOrResizeBlock}
              onSelectBlock={(b) => {
                setSelectedBlock(b);
                setDraftRange(null);
                setBlockModalOpen(true);
              }}
              onCompleteBlock={handleCompleteBlock}
              onStrugglingBlock={(b) => {
                setWoopBlock(b);
                setWoopOpen(true);
              }}
              onOpenNewBlockModal={() => {
                const { start, end } = findNextEmptySlot(
                  60,
                  blocksQuery.data || [],
                  externalEventsQuery.data || []
                );
                setSelectedBlock(null);
                setDraftRange({ start, end });
                setBlockModalOpen(true);
              }}
              onOpenSeriesModal={() => setSeriesModalOpen(true)}
              onConflictBlocked={(msg) => showToast(msg)}
            />
          </div>

          <div className={`${mobileTab === "coach" ? "flex w-full lg:w-auto" : "hidden"} lg:flex h-full`}>
            <RightSidebar
              telemetry={telemetryQuery.data}
              reactions={reactionsQuery.data || []}
              onOpenSundayReview={() => navigate("/review")}
            />
          </div>
        </div>
      )}

      {/* Mobile Bottom-Tab Navigation (<1024px per Section 3) */}
      {activeSeason && (
        <nav
          aria-label="Mobile workspace navigation"
          className="lg:hidden shrink-0 h-14 border-t border-spark-border bg-spark-canvas grid grid-cols-4"
        >
          <button
            type="button"
            onClick={() => setMobileTab("goals")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              mobileTab === "goals" ? "text-spark-accent" : "text-spark-muted"
            }`}
          >
            <Target className="h-4 w-4" />
            Goals
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("calendar")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              mobileTab === "calendar" ? "text-spark-accent" : "text-spark-muted"
            }`}
          >
            <CalendarDays className="h-4 w-4" />
            Calendar
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("coach")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              mobileTab === "coach" ? "text-spark-accent" : "text-spark-muted"
            }`}
          >
            <Activity className="h-4 w-4" />
            Coach
          </button>
          <button
            type="button"
            onClick={() => navigate("/review")}
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-spark-muted"
          >
            <ClipboardCheck className="h-4 w-4" />
            Review
          </button>
        </nav>
      )}

      {/* Toast Banner */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-5 right-5 z-50 rounded-xl bg-spark-ink text-spark-canvas px-4 py-2.5 text-xs font-semibold shadow-lg"
        >
          {toast}
        </div>
      )}

      {/* First-time Registered User Onboarding Spotlight Tour */}
      <OnboardingTour
        open={tourOpen}
        onSwitchMobileTab={setMobileTab}
        onSkip={() => {
          if (user) clearTourPendingForUser(user.id);
          setMobileTab("calendar");
          setTourOpen(false);
        }}
        onFinish={() => {
          if (user) clearTourPendingForUser(user.id);
          setMobileTab("calendar");
          setTourOpen(false);
          if ((goalsQuery.data?.length ?? 0) === 0) {
            setGoalWizardOpen(true);
          }
        }}
      />

      {/* Modals */}
      <SeasonCreateModal
        open={seasonModalOpen}
        onOpenChange={setSeasonModalOpen}
        onCreated={() => {
          void qc.invalidateQueries({ queryKey: ["seasons"] });
          setGoalWizardOpen(true);
        }}
      />

      {activeSeason && (
        <GoalWizardModal
          open={goalWizardOpen}
          onOpenChange={setGoalWizardOpen}
          season={activeSeason}
          onGoalCreated={() => {
            void qc.invalidateQueries({ queryKey: ["goals"] });
            void qc.invalidateQueries({ queryKey: ["telemetry"] });
            showToast("Goal pinned to Season.");
          }}
        />
      )}

      <TimeBlockModal
        open={blockModalOpen}
        onOpenChange={setBlockModalOpen}
        block={selectedBlock}
        draftRange={draftRange}
        goals={goalsQuery.data || []}
        supportAreas={supportAreasQuery.data || []}
        blocks={blocksQuery.data || []}
        externalEvents={externalEventsQuery.data || []}
        onSave={handleSaveBlockModal}
        onDelete={handleDeleteBlock}
        onTriggerWoop={(b) => {
          setWoopBlock(b);
          setWoopOpen(true);
        }}
      />

      <WoopFallbackModal
        open={woopOpen}
        onOpenChange={setWoopOpen}
        block={woopBlock}
        onResolved={(res) => {
          invalidateAll();
          showToast(
            res.block.is_fallback
              ? "WOOP fallback activated — block resized to protect momentum."
              : res.block.state === "SKIPPED"
              ? "Skip logged for Sunday friction diagnostics."
              : "Block rescheduled."
          );
        }}
      />

      <BlockSeriesModal
        open={seriesModalOpen}
        onOpenChange={setSeriesModalOpen}
        seriesList={seriesQuery.data || []}
        goals={goalsQuery.data || []}
        supportAreas={supportAreasQuery.data || []}
        anchorDate={anchorDate}
        onChanged={() => {
          void qc.invalidateQueries({ queryKey: ["block-series"] });
          invalidateAll();
        }}
      />
    </div>
  );
}
