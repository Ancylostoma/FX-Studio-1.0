/**
 * Shared constants and types between the Juanita server and web clients.
 * Keep this file dependency-free so both Vite and the Node bundle can consume it as source.
 */

export const TASK_STATUSES = [
  'pending',
  'running',
  'awaiting_approval',
  'completed',
  'failed',
  'paused',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Something the person asked for, that Juanita plans and carries out step by step. */
export const MISSION_STATUSES = [
  'created',
  'planning',
  'waiting_approval',
  'waiting_browser',
  'waiting_authorization',
  'ready',
  'running',
  'verifying',
  'completed',
  'partially_completed',
  'failed',
  'paused',
  'cancelled',
] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];
export const MISSION_OVER: readonly MissionStatus[] = ['completed', 'partially_completed', 'failed', 'cancelled'];

/** What a plan can be made of. Nothing outside this list can be planned or run. */
export const STEP_KINDS = ['gather', 'check', 'browse', 'by_hand', 'think', 'compare_groups', 'save', 'publish_page'] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** How far Juanita may go on a site: look, write without sending, or press buttons with approval. */
export const SITE_LEVELS = ['read', 'prepare', 'execute'] as const;
export type SiteLevel = (typeof SITE_LEVELS)[number];

export const SUGGESTION_TYPES = ['overdue_tasks', 'unanswered_questions', 'connector_down', 'ad_unpublished', 'group_to_join', 'group_stale', 'recurring_mission', 'mission_waiting', 'next_step'] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'executing',
  'executed',
  'failed',
  'expired',
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const AI_PROVIDER_KINDS = ['anthropic', 'openai_compatible', 'ollama'] as const;
export type AiProviderKind = (typeof AI_PROVIDER_KINDS)[number];

/** Implementation maturity of a connector type, reported honestly in the UI. */
export const CONNECTOR_MATURITY = [
  'implemented', // code exists and is wired
  'tested_mock', // covered by automated tests against mock services
  'connected_real', // a real account has been connected (runtime state)
  'operational', // connected and last health check succeeded (runtime state)
  'blocked', // blocked by missing authorization or platform restrictions
  'planned', // not implemented yet
] as const;
export type ConnectorMaturity = (typeof CONNECTOR_MATURITY)[number];

export const CONNECTOR_ACCOUNT_STATUSES = [
  'not_configured',
  'connected',
  'error',
  'demo',
  'disconnected',
] as const;
export type ConnectorAccountStatus = (typeof CONNECTOR_ACCOUNT_STATUSES)[number];

export interface ConnectorPermissions {
  /** Read authorized information. */
  read: boolean;
  /** Prepare drafts inside Juanita (never leaves Juanita without approval). */
  draft: boolean;
  /** Propose external actions (each one still requires explicit approval). */
  action: boolean;
  /** Allow content from this connector to be sent to the configured AI provider. */
  ai: boolean;
}

export const DEFAULT_CONNECTOR_PERMISSIONS: ConnectorPermissions = {
  read: true,
  draft: true,
  action: false,
  ai: false,
};

export const MCP_TOOL_PERMISSIONS = ['blocked', 'read', 'draft', 'action'] as const;
export type McpToolPermission = (typeof MCP_TOOL_PERMISSIONS)[number];

export const FACEBOOK_MODES = ['official', 'assisted', 'import', 'unsupported'] as const;
export type FacebookMode = (typeof FACEBOOK_MODES)[number];

export const SCHEDULE_KINDS = [
  'daily_briefing',
  'weekly_report',
  'connector_check',
  'deadline_monitor',
  'agent_prompt',
] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

/** Interval presets offered in the UI, in minutes. */
export const SCHEDULE_INTERVAL_PRESETS = [60, 120, 240, 360, 720] as const;

export const NOTIFICATION_KINDS = ['info', 'alert', 'approval', 'deadline', 'briefing', 'error'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/**
 * Provenance tags the agent uses to separate verified data from assumptions.
 * The UI renders them as badges.
 */
export const PROVENANCE_TAGS = {
  verified: 'Verificado',
  user: 'Dado por ti',
  assumption: 'Suposición',
  suggestion: 'Sugerencia',
} as const;
export type ProvenanceKind = keyof typeof PROVENANCE_TAGS;

export const PROVENANCE_REGEX = /\[(Verificado|Dado por ti|Suposición|Sugerencia|Verified|User-provided|Assumption|Suggestion)\]/g;

export function provenanceKindFromLabel(label: string): ProvenanceKind | null {
  switch (label) {
    case 'Verificado':
    case 'Verified':
      return 'verified';
    case 'Dado por ti':
    case 'User-provided':
      return 'user';
    case 'Suposición':
    case 'Assumption':
      return 'assumption';
    case 'Sugerencia':
    case 'Suggestion':
      return 'suggestion';
    default:
      return null;
  }
}

/** Real-time event pushed from server to clients over SSE. */
export type MarlaEvent =
  | { type: 'notification'; notificationId: string; title: string; kind: NotificationKind }
  | { type: 'activity'; activityId: string; summary: string; runId?: string | null }
  | { type: 'run'; runId: string; status: TaskStatus; conversationId?: string | null }
  | { type: 'message'; conversationId: string; messageId: string }
  | { type: 'approval'; approvalId: string; status: ApprovalStatus }
  | { type: 'automation'; stopped: boolean }
  | { type: 'mission'; missionId: string; status: MissionStatus }
  | { type: 'browser'; change: 'job' | 'status' | 'permissions' }
  | { type: 'suggestion' };

export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}
