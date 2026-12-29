import type { ApprovalStatus, AutoPlace, Capability, ContentCategory, DestinationType, MissionStatus, PublicationStatus, SiteLevel, StepKind, SuggestionType, TaskStatus } from '@marla/shared';

export interface User {
  id: string;
  email: string;
  name: string;
  locale: 'es' | 'en';
  timezone: string;
  aiConsent: boolean;
  aiConsentAt: string | null;
  agentMemoryWrites: boolean;
  automationStopped: boolean;
  retentionDays: number;
  notifyEmail: boolean;
  notifyPush: boolean;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  dueAt: string | null;
  projectId: string | null;
  source: string;
  externalRef: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  status: string;
  createdAt: string;
  taskCount: number;
  completedCount: number;
}

export interface Approval {
  id: string;
  status: ApprovalStatus;
  action: string;
  title: string;
  targetAccount: string;
  destination: string;
  consequences: string;
  payload: unknown;
  result: unknown;
  error: string | null;
  expiresAt: string | null;
  createdAt: string;
  decidedAt: string | null;
  executedAt: string | null;
  connectorId: string | null;
  runId: string | null;
  why?: string | null;
  /** execute | sensitive */
  risk?: string;
  supported?: boolean;
  verifiable?: boolean;
  permissions?: string[];
  missionId?: string | null;
  version?: number;
}

export interface FoundItem {
  title: string;
  url?: string;
  note?: string;
}
export interface MissionStep {
  id: string;
  kind: StepKind;
  title: string;
  level: string;
  status: MissionStatus | 'skipped';
  input: { url?: string; site?: string; capture?: boolean; messages?: boolean };
  output: { text?: string; items?: FoundItem[]; unchecked?: string[]; byPerson?: boolean } | null;
  verified: boolean | null;
  error: string | null;
  manual: { url: string; capture: boolean; resume: boolean } | null;
  /** The groups to choose from, when the order fits several. */
  options?: { id: string; name: string }[] | null;
}
export interface Mission {
  id: string;
  title: string;
  goal: string;
  understanding: string | null;
  unsupported: { what: string; why: string; instead: string }[] | null;
  status: MissionStatus;
  waitReason: string | null;
  waitDetail: string | null;
  error: string | null;
  result: string | null;
  items: FoundItem[] | null;
  approvedAt: string | null;
  createdAt: string;
  finishedAt: string | null;
  cost: { usd: number; requests: number };
  steps: MissionStep[];
}
export interface Suggestion {
  id: string;
  type: SuggestionType;
  title: string;
  reason: string;
  context: string | null;
  benefit: string | null;
  permissions: string[];
  action: { kind: 'mission' | 'link' | 'repeat' };
}
export interface SiteAccess {
  id: string;
  site: string;
  level: SiteLevel;
  account: string | null;
  expiresAt: string | null;
  inChrome: boolean;
}
export interface Authorization {
  id: string;
  title: string;
  account: string;
  target: string;
  usedCount: number;
  maxCount: number;
  perDay: number;
  expiresAt: string;
  conditions: { contains?: string; category?: ContentCategory; maxPhotos?: number; fromHour?: number; toHour?: number };
}
export interface BrowserDevice {
  id: string;
  name: string;
  version: string;
  online: boolean;
  paused: boolean;
  lastSeenAt: string | null;
  currentSite: string | null;
}
/** «Facebook automático»: the permission that is given once, and how much of it was used today. */
export interface FacebookAuto {
  on: boolean;
  perDay: number;
  places: AutoPlace[];
  expiresAt: string | null;
  usedToday: number;
  maxPerDay: number;
  groups: number;
  /** Until when she may read their chats in Messenger. Null: she may not. */
  messagesUntil: string | null;
}

/** Their WhatsApp Web: to read, or also to write what they order. */
export interface WhatsappAccess {
  /** Null: she may not enter. */
  until: string | null;
  writes: boolean;
  perDay: number;
  usedToday: number;
  maxPerDay: number;
  /** Whether she may post their statuses without asking each time. */
  statuses: boolean;
  statusesToday: number;
  maxStatuses: number;
  /** Whether Chrome lets the extension in. */
  inChrome: boolean;
}

/** Publishing in their Telegram without asking each time. */
export interface TelegramAccess {
  on: boolean;
  perDay: number;
  expiresAt: string | null;
  usedToday: number;
  maxPerDay: number;
  /** Channels where the bot may write. */
  chats: number;
}
export interface TelegramChat {
  id: string;
  title: string;
  kind: 'channel' | 'group';
  username: string | null;
  /** Whether the bot may write there. */
  can: boolean;
}

export interface ControlOverview {
  stopped: boolean;
  missions: Mission[];
  approvals: Approval[];
  devices: BrowserDevice[];
  sites: SiteAccess[];
  authorizations: Authorization[];
  whatsapp: WhatsappAccess;
  /** Missing when the server is older than the app. */
  telegram?: TelegramAccess;
  suggestions: Suggestion[];
  mutedSuggestions: SuggestionType[];
  browser: { id: string; kind: string; site: string; status: string; error: string | null; createdAt: string }[];
  schedules: { id: string; name: string; nextRunAt: string | null; lastStatus: string | null }[];
  budget: { spentUsd: number; limitUsd: number };
}

export interface Activity {
  id: string;
  type: string;
  summary: string;
  connector: string | null;
  dataAccessed: string | null;
  requiresApproval: boolean;
  details: unknown;
  runId: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  connector: string | null;
  approvalId: string | null;
  result: string;
  details: unknown;
  ip: string | null;
  createdAt: string;
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  important: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface Connector {
  id: string;
  type: string;
  /** Catalog entry backed by an official MCP server, e.g. "canva". */
  preset?: string | null;
  name: string;
  label: string;
  status: string;
  mode: string;
  config: Record<string, unknown>;
  permissions: { read: boolean; draft: boolean; action: boolean; ai: boolean };
  hasCredentials: boolean;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  maturity: string;
  createdAt: string;
}

export interface CatalogEntry {
  type: string;
  name: string;
  description: string;
  maturity: string;
  authModes: string[];
  requirements: string[];
  limitations: string[];
  oauthProvider: string | null;
  oauthReady: boolean;
  docsUrl?: string | null;
}

export interface Schedule {
  id: string;
  name: string;
  kind: string;
  cron: string | null;
  intervalMinutes: number | null;
  timezone: string;
  enabled: boolean;
  paused: boolean;
  config: Record<string, unknown>;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  connectorId: string | null;
  projectId: string | null;
  description?: string;
  connector?: { id: string; label: string; type: string; status: string } | null;
}

export interface JobRun {
  id: string;
  scheduleId: string | null;
  kind: string;
  status: string;
  scheduledFor: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  output: unknown;
  attempts: number;
  createdAt: string;
}

export interface Provider {
  id: string;
  kind: 'anthropic' | 'openai_compatible' | 'ollama';
  label: string;
  model: string;
  baseUrl: string | null;
  isDefault: boolean;
  hasApiKey: boolean;
  external: boolean;
  settings: { effort?: string; price?: { input: number; output: number } };
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

export interface Briefing {
  id: string;
  kind: string;
  content: string;
  aiSummary: string | null;
  data: { title?: string; sections?: { title: string; lines: string[]; connectorId?: string | null; aiAllowed?: boolean }[] } | null;
  createdAt: string;
}

export interface Draft {
  id: string;
  kind: string;
  targetType: string | null;
  targetId: string | null;
  title: string;
  content: string;
  tone: string | null;
  status: string;
  approvalId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Ad {
  id: string;
  /** What the person said about it: the only source of facts. */
  details: string;
  status: 'writing' | 'ready' | 'failed';
  error: string | null;
  title: string;
  description: string;
  category: string | null;
  facebookText: string;
  revolicoAt: string | null;
  facebookAt: string | null;
  createdAt: string;
  updatedAt: string;
  checks: { notGiven: string[]; similarTo: string | null };
}

export interface Run {
  id: string;
  status: TaskStatus;
  trigger: string;
  specialist: string | null;
  input: string | null;
  output: string | null;
  error: string | null;
  iterations: number;
  inputTokens: number;
  outputTokens: number;
  conversationId: string | null;
  parentRunId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface Conversation {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  toolCalls: { id: string; name: string; input: unknown }[] | null;
  toolName: string | null;
  runId: string | null;
  createdAt: string;
  /** What the person attached to it. */
  media?: Media[];
  documents?: { id: string; name: string }[];
}

/** A private photo. Its addresses are signed and stop working after a while. */
export interface Media {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  animated: boolean;
  scanned: boolean;
  createdAt: string;
  thumbUrl: string;
  viewUrl: string;
}
export interface PublicationPhoto extends Media {
  caption: string | null;
  altText: string | null;
  /** The site already has it. */
  uploaded: boolean;
  error: string | null;
  warnings: string[];
}
export interface Destination {
  type: DestinationType;
  id: string | null;
  name: string | null;
  url: string | null;
  connectorId: string | null;
}
export interface DestinationCheck {
  capabilities: Capability[];
  way: 'api' | 'browser' | 'by_hand';
  ready: boolean;
  reason: string;
  fix: 'connect_page' | 'connect_telegram' | 'page_actions' | 'connect_extension' | 'update_extension' | 'open_computer' | 'resume_browser' | null;
  needsComputer: boolean;
  media: boolean;
}
export interface Publication {
  id: string;
  version: number;
  status: PublicationStatus;
  text: string;
  category: ContentCategory | null;
  way: string | null;
  mode: string | null;
  destination: Destination | null;
  media: PublicationPhoto[];
  check: DestinationCheck | null;
  approvalId: string | null;
  conversationId: string | null;
  attemptedAt: string | null;
  publishedAt: string | null;
  postUrl: string | null;
  verifiedBy: 'api' | 'screen' | 'person' | null;
  note: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface Destinations {
  /** `missing`: the bot may not write there. Not there when the server is older than the app. */
  telegram?: (Destination & { missing?: string[] })[];
  pages: Destination[];
  groups: Destination[];
  profile: Destination;
  errors: string[];
}

export interface Memory {
  id: string;
  kind: string;
  content: string;
  source: string;
  pinned: boolean;
  createdAt: string;
}

export interface DocumentItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  summary: string | null;
  text?: string;
  createdAt: string;
}

/** Something that Juanita did, is doing or could not do, for the list in the home page. */
export interface Recent {
  id: string;
  kind: 'mission' | 'publication' | 'chat' | 'review';
  title: string;
  detail: string | null;
  status: string;
  at: string;
  link: string;
}

export interface Dashboard {
  user: { name: string; timezone: string; automationStopped: boolean; aiConsent: boolean };
  priorities: Task[];
  upcoming: Task[];
  approvals: Approval[];
  alerts: Notification[];
  recent: Recent[];
  nextSchedule: { id: string; name: string; nextRunAt: string; description: string } | null;
  briefing: Briefing | null;
  connectors: { id: string; type: string; label: string; status: string; lastError: string | null; aiAllowed: boolean }[];
  unreadNotifications: number;
  setup: { hasProvider: boolean; hasConnector: boolean; failingSchedules: number };
}
