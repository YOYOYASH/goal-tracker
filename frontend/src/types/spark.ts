export type GoalStatus = "ON_TRACK" | "AT_RISK" | "OFF_TRACK";
export type EnergyLevel = "HIGH" | "MEDIUM" | "LOW";
export type BlockState = "PLANNED" | "COMPLETED" | "SKIPPED";
export type SkipReason =
  | "LOW_ENERGY"
  | "OVERRUN"
  | "DISTRACTION"
  | "EXTERNAL_INTERRUPTION"
  | "SCOPE_CREEP"
  | "OTHER";

export interface User {
  id: string;
  email: string;
  full_name: string;
  timezone: string;
  is_demo: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: User;
}

export interface Season {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  current_week_number: number;
  total_weeks: number;
  share_token: string | null;
  share_enabled: boolean;
  created_at: string;
}

export interface RoadblockPlan {
  id: string;
  goal_id: string;
  obstacle_trigger: string;
  fallback_action: string;
  fallback_duration_mins: number;
  trigger_category: SkipReason | null;
  created_at: string;
}

export interface Goal {
  id: string;
  season_id: string;
  title: string;
  approach_statement: string;
  wish_statement: string | null;
  outcome_vision: string | null;
  target_weekly_blocks: number;
  default_block_duration_mins: number;
  finish_line_date: string;
  color_hex: string;
  icon_slug: string;
  status: GoalStatus;
  is_archived: boolean;
  sort_order: number;
  roadblock_plans: RoadblockPlan[];
  created_at: string;
}

export interface SupportArea {
  id: string;
  name: string;
  description?: string;
  color_hex: string;
  icon_slug: string;
  is_default: boolean;
  created_at: string;
}

export interface TaskItem {
  id: string;
  goal_id: string | null;
  support_area_id: string | null;
  title: string;
  estimated_minutes: number;
  energy_level: EnergyLevel;
  is_completed: boolean;
  created_at: string;
}

export interface BlockSeries {
  id: string;
  goal_id: string | null;
  support_area_id: string | null;
  title: string;
  days_of_week: number[];
  local_start_time: string;
  duration_mins: number;
  energy_level: EnergyLevel;
  where_statement: string;
  what_statement: string;
  is_active: boolean;
  created_at: string;
}

export interface TimeBlock {
  id: string;
  task_id: string | null;
  goal_id: string | null;
  support_area_id: string | null;
  series_id: string | null;
  title: string;
  start_time: string;
  end_time: string;
  energy_level: EnergyLevel;
  state: BlockState;
  is_fallback: boolean;
  fallback_roadblock_id: string | null;
  original_duration_mins: number | null;
  skip_reason: SkipReason | null;
  skip_notes: string | null;
  where_statement: string;
  what_statement: string;
  gcal_event_id: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExternalCalendarEvent {
  id: string;
  source: string;
  calendar_id: string;
  external_id: string;
  title: string;
  start_time: string;
  end_time: string;
  is_all_day: boolean;
}

export interface GoalTelemetry {
  goal_id: string;
  goal_title: string;
  color_hex: string;
  icon_slug: string;
  status: GoalStatus;
  target_weekly_blocks: number;
  target_weekly_hours: number;
  planned_hours: number;
  completed_hours: number;
  fallback_completed_hours: number;
  planned_blocks: number;
  completed_blocks: number;
  fallback_completed_blocks: number;
  skipped_blocks: number;
  health_badge: GoalStatus;
}

export interface SkipBreakdownItem {
  reason: SkipReason;
  count: number;
  percentage: number;
}

export interface EnergyDistributionItem {
  energy_level: EnergyLevel;
  planned_hours: number;
  completed_hours: number;
}

export interface TelemetrySummary {
  season_id: string;
  week_number: number;
  week_start_date: string;
  week_end_date: string;
  consistency_score: number;
  target_consistency: number;
  planned_blocks: number;
  actioned_or_elapsed_blocks: number;
  completed_blocks: number;
  fallback_completed_blocks: number;
  skipped_blocks: number;
  fallback_activation_rate: number;
  support_area_hours: number;
  goals: GoalTelemetry[];
  skip_breakdown: SkipBreakdownItem[];
  energy_distribution: EnergyDistributionItem[];
}

export interface WeeklyReview {
  id: string;
  season_id: string;
  week_number: number;
  week_start_date: string;
  week_end_date: string;
  consistency_score: number;
  planned_blocks_count: number;
  completed_blocks_count: number;
  fallback_completed_count: number;
  skipped_blocks_count: number;
  goal_health_snapshot: GoalTelemetry[];
  friction_summary: string;
  adjustment_plan: string;
  is_submitted: boolean;
  submitted_at: string | null;
  share_token: string | null;
  share_enabled: boolean;
  created_at: string;
}

export interface ApproachFramingResponse {
  is_avoidance: boolean;
  matched_terms: string[];
  suggestions: string[];
  rationale: string;
  source: string;
}

export interface AICoachToolCall {
  tool_name: string;
  summary: string;
  data: Record<string, unknown>;
}

export interface AICoachResponse {
  answer: string;
  mode: "llm" | "deterministic";
  tool_calls: AICoachToolCall[];
}

export interface BuddyReaction {
  id: string;
  goal_id: string | null;
  emoji: string;
  sender_name: string;
  message: string | null;
  created_at: string;
}

export interface PublicShareData {
  share_kind: string;
  owner_first_name: string;
  season_title: string;
  week_number: number;
  total_weeks: number;
  consistency_score: number;
  target_consistency: number;
  goals: Array<{
    id: string;
    title: string;
    approach_statement: string;
    color_hex: string;
    icon_slug: string;
    status: GoalStatus;
    target_weekly_blocks: number;
    completed_blocks: number;
    progress_pct: number;
  }>;
  reactions: BuddyReaction[];
  updated_at: string;
}

export interface IntegrationSettings {
  llm_provider: string | null;
  llm_model: string | null;
  llm_base_url: string | null;
  has_llm_key: boolean;
  server_default_llm_available: boolean;
  gcal_connected: boolean;
  gcal_oauth_configured: boolean;
  gcal_spark_calendar_id: string | null;
  gcal_overlay_calendar_ids: string[];
  gcal_ics_url: string | null;
  gcal_last_synced_at: string | null;
  email_reminders_enabled: boolean;
  has_push_subscription: boolean;
}

export interface WebhookSubscription {
  id: string;
  name: string;
  url: string;
  has_secret: boolean;
  events: string[];
  is_active: boolean;
  created_at: string;
}

export interface SkipResponse {
  block: TimeBlock;
  triggered_roadblock: RoadblockPlan | null;
  available_roadblocks: RoadblockPlan[];
  consistency_score: number;
}
