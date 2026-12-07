export type AgentState =
  | "idle"
  | "working"
  | "reading"
  | "delegating"
  | "waiting_input"
  | "error"
  | "offline";

export type TaskStatus =
  | "running"
  | "completed"
  | "failed"
  | "timeout"
  | "stalled"
  | "unavailable";

export type TaskActivity =
  | "typing"
  | "reading"
  | "shell"
  | "thinking"
  | "waiting"
  | "idle";

export interface AgentStats {
  completed: number;
  failed: number;
  timedOut: number;
  active: number;
}

export interface AgentProgression {
  xp: number;
  level: number;
  title: string;
  deskTier: 1 | 2 | 3 | 4;
  xpInLevel: number;
  xpForNextLevel: number;
  streak: number;
}

export interface QuotaWindow {
  label: string;
  remainingPct: number | null;
  usedPct?: number | null;
  resetsAt?: string | null;
  detail?: string | null;
}

export interface AgentQuota {
  source: "cli" | "session" | "runs" | "push" | "unavailable";
  updatedAt: string;
  primaryRemainingPct: number | null;
  summary: string;
  windows: QuotaWindow[];
}

export interface ChatTurn {
  id: string;
  role: "prompt" | "assistant" | "tool" | "error" | "system";
  title?: string;
  content: string;
  toolName?: string;
  timestamp?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  costUsd?: number | null;
}

export interface NotificationAlert {
  id: string;
  taskId: string;
  agentId: string;
  parentAgentId: string | null;
  status: TaskStatus;
  title: string;
  body: string;
  timestamp: string;
  /** Earlier IDs the same task was shown under (e.g. `relay:<pid>` before its artifact appeared). */
  relatedTaskIds?: string[];
}

export interface AgentInfo {
  id: string;
  name: string;
  binary: string;
  installed: boolean;
  authenticated: boolean | null;
  version: string | null;
  path: string | null;
  color: string;
  accentColor: string;
  role: string;
  lanes: string[];
  state: AgentState;
  activity: TaskActivity;
  statusText: string;
  currentTaskId: string | null;
  activePids: number[];
  lastSeenAt: string | null;
  stats: AgentStats;
  quota: AgentQuota | null;
  progression?: AgentProgression;
}

export interface DelegationTask {
  id: string;
  source: "relay" | "process" | "api" | "demo";
  parentAgentId: string | null;
  agentId: string;
  lane: string | null;
  model: string | null;
  effort: string | null;
  status: TaskStatus;
  activity: TaskActivity;
  workdir: string | null;
  repoName: string | null;
  briefSummary: string;
  briefFull: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  touchedFiles: string[];
  finalMessage: string | null;
  errorMessage: string | null;
  recentLogs: string[];
  chatTurns: ChatTurn[];
  tokenUsage?: TokenUsage | null;
  pid: number | null;
  artifactDir: string | null;
}

export interface DelegationEdge {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  taskId: string;
  lane: string | null;
  label: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MonitorEvent {
  id: string;
  timestamp: string;
  type: string;
  agentId: string;
  parentAgentId?: string | null;
  taskId?: string | null;
  message: string;
  level: "info" | "success" | "warn" | "error";
}

export interface FleetLane {
  name: string;
  implementer: string;
  model?: string;
  effort?: string;
  variant?: string;
  readOnly?: boolean;
  source: "global" | "project";
}

export interface MonitorSummary {
  totalAgents: number;
  readyAgents: number;
  activeTasks: number;
  activeDelegations: number;
  completedTasks: number;
  failedTasks: number;
}

export interface MonitorSnapshot {
  startedAt: string;
  demoMode: boolean;
  agents: AgentInfo[];
  lanes: FleetLane[];
  tasks: DelegationTask[];
  edges: DelegationEdge[];
  events: MonitorEvent[];
  summary: MonitorSummary;
  employeeOfTheDayId: string | null;
}
