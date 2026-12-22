import { robot, tint } from "../office/sprites";
import React, { useState } from "react";
import {
  Activity,
  Bot,
  Terminal,
  Bell,
  BellRing,
  ChevronRight,
} from "lucide-react";
import type {
  AgentInfo,
  DelegationTask,
  FleetLane,
  MonitorEvent,
} from "../../shared/types";
import { ChatLogView } from "./ChatLogView";

export type Panel = "Overview" | "Run" | "Activity";
interface InspectorPanelProps {
  panel: Panel;
  setPanel: (panel: Panel) => void;
  agents: AgentInfo[];
  lanes: FleetLane[];
  employeeOfTheDayId: string | null;
  selectedAgent: AgentInfo | null;
  selectedTask: DelegationTask | null;
  events: MonitorEvent[];
  onSelectAgent: (agentId: string) => void;
  onSelectTask: (taskId: string) => void;
  isWatchingTask: (taskId: string) => boolean;
  onToggleWatchTask: (taskId: string) => void;
  isWatchingAgent: (agentId: string) => boolean;
  onToggleWatchAgent: (agentId: string) => void;
}

function Portrait({ agent }: { agent: AgentInfo }) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    ctx.resetTransform();
    ctx.clearRect(0, 0, 42, 40);
    ctx.translate(21, 25);
    robot(ctx, agent, 12);
  }, [agent]);
  return (
    <canvas
      aria-hidden="true"
      className="portrait"
      width={42}
      height={40}
      ref={canvas}
    />
  );
}

function quotaBarColor(pct: number): string {
  if (pct <= 20) return "var(--vermilion)";
  if (pct <= 50) return "var(--ochre)";
  return "var(--olive)";
}

function formatResetTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return "";
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `resets ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `resets ${hrs}h`;
  const days = Math.round(hrs / 24);
  return `resets ${days}d`;
}

function formatDuration(
  ms: number | null,
  startedAt: string,
  status: DelegationTask["status"],
): string {
  const effective =
    status === "running"
      ? Math.max(0, Date.now() - Date.parse(startedAt))
      : (ms ?? 0);
  if (effective < 1000) return `${effective}ms`;
  const s = Math.round(effective / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  panel,
  setPanel,
  agents,
  lanes,
  employeeOfTheDayId,
  selectedAgent,
  selectedTask,
  events,
  onSelectAgent,
  onSelectTask,
  isWatchingTask,
  onToggleWatchTask,
  isWatchingAgent,
  onToggleWatchAgent,
}) => {
  const [logMode, setLogMode] = useState<"chat" | "raw">("chat");
  const watchingCurrentTask = selectedTask
    ? isWatchingTask(selectedTask.id)
    : false;
  const watchingCurrentAgent = selectedAgent
    ? isWatchingAgent(selectedAgent.id)
    : false;

  const taskAgentColor =
    agents.find((a) => a.id === selectedTask?.agentId)?.color ||
    selectedAgent?.color ||
    "#E87A35";

  const scroll = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const container = scroll.current;
    if (!container) return;
    const nav = container.querySelector<HTMLElement>(".panel-nav");
    const compact = container.clientHeight < 520 && panel !== "Overview";
    container.scrollTop = compact && nav ? nav.offsetTop - 6 : 0;
  }, [panel, selectedAgent?.id, panel === "Run" ? selectedTask?.id : null]);
  return (
    <aside className="inspector">
      <div className="inspector-scroll" ref={scroll}>
        <section className="drawer-section">
          <div className="sec-header fleet-heading">
            <h2>
              Agent fleet <small>{agents.length}</small>
            </h2>
            <span>{lanes.length} lanes</span>
          </div>
          <div className="agent-roster">
            {agents.map((agent) => {
              const pct = agent.quota?.primaryRemainingPct;
              const selected = selectedAgent?.id === agent.id;
              return (
                <button
                  key={agent.id}
                  type="button"
                  aria-pressed={selected}
                  className={"roster-tile" + (selected ? " selected" : "")}
                  style={{ "--hue": tint(agent) } as React.CSSProperties}
                  onClick={() => onSelectAgent(agent.id)}
                  title={agent.statusText}
                >
                  <Portrait agent={agent} />
                  <span className="roster-copy">
                    <strong>{agent.name}</strong>
                    <span className="presence">
                      <i className={"led " + agent.state} />
                      {agent.state.replace("_", " ")}
                      {pct != null && (
                        <span title="Quota remaining">{pct}%</span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        <nav className="panel-nav" aria-label="Inspector">
          {(["Overview", "Run", "Activity"] as const).map((name, i) => {
            const Icon = [Bot, Terminal, Activity][i];
            return (
              <button
                key={name}
                aria-pressed={panel === name}
                onClick={() => setPanel(name)}
              >
                <Icon size={15} />
                {name}
              </button>
            );
          })}
        </nav>
        {panel === "Run" && (
          <>
            {selectedTask ? (
              <section className="drawer-section">
                <div className="sec-header">
                  <span className="sec-title">
                    Run ·{" "}
                    {selectedTask.parentAgentId
                      ? `${selectedTask.parentAgentId} → ${selectedTask.agentId}`
                      : selectedTask.agentId}
                  </span>
                  <div
                    style={{ display: "flex", alignItems: "center", gap: 6 }}
                  >
                    {selectedTask.status === "running" && (
                      <button
                        type="button"
                        className={`watch-btn ${watchingCurrentTask ? "watching" : ""}`}
                        onClick={() => onToggleWatchTask(selectedTask.id)}
                        title={
                          watchingCurrentTask
                            ? "Alert enabled when this task ends"
                            : "Notify me when this task ends"
                        }
                      >
                        {watchingCurrentTask ? (
                          <BellRing size={11} />
                        ) : (
                          <Bell size={11} />
                        )}
                        {watchingCurrentTask ? "Watching" : "Notify"}
                      </button>
                    )}
                    <span
                      className={`badge ${
                        selectedTask.status === "completed"
                          ? "badge-ok"
                          : selectedTask.status === "running"
                            ? "badge-run"
                            : selectedTask.status === "timeout" ||
                                selectedTask.status === "stalled"
                              ? "badge-warn"
                              : "badge-err"
                      }`}
                    >
                      {selectedTask.status}
                    </span>
                  </div>
                </div>

                <div className="run-title">{selectedTask.briefSummary}</div>

                <div className="kv-grid">
                  <span className="kv-label">Model</span>
                  <span className="kv-val kv-mono">
                    {selectedTask.model || "default"}
                    {selectedTask.effort ? ` (${selectedTask.effort})` : ""}
                  </span>

                  <span className="kv-label">Repo</span>
                  <span
                    className="kv-val kv-mono"
                    title={selectedTask.workdir || undefined}
                  >
                    {selectedTask.repoName || selectedTask.workdir || "—"}
                  </span>

                  <span className="kv-label">Exit / Time</span>
                  <span className="kv-val kv-mono">
                    {selectedTask.exitCode !== null
                      ? `exit ${selectedTask.exitCode} · `
                      : ""}
                    {formatDuration(
                      selectedTask.durationMs,
                      selectedTask.startedAt,
                      selectedTask.status,
                    )}
                  </span>

                  {selectedTask.lane && (
                    <>
                      <span className="kv-label">Lane</span>
                      <span className="kv-val kv-mono">
                        {selectedTask.lane}
                      </span>
                    </>
                  )}

                  {selectedTask.touchedFiles.length > 0 && (
                    <>
                      <span className="kv-label">Touched</span>
                      <span className="kv-val kv-mono">
                        {selectedTask.touchedFiles.length} file
                        {selectedTask.touchedFiles.length === 1 ? "" : "s"}{" "}
                        modified
                      </span>
                    </>
                  )}
                </div>

                {selectedTask.errorMessage && (
                  <div className="error-box">
                    <div className="error-box-title">
                      Failure Diagnostic
                      {selectedTask.exitCode !== null
                        ? ` · Exit ${selectedTask.exitCode}`
                        : ""}
                    </div>
                    <div className="error-box-body">
                      {selectedTask.errorMessage}
                    </div>
                  </div>
                )}

                {selectedTask.touchedFiles.length > 0 && (
                  <div>
                    <div className="sec-title" style={{ marginBottom: 4 }}>
                      Touched Files
                    </div>
                    <div className="mono-box" style={{ maxHeight: 78 }}>
                      {selectedTask.touchedFiles.join("\n")}
                    </div>
                  </div>
                )}

                {/* Chat-style Log Transcript + Raw Toggle */}
                <div>
                  <div className="sec-header" style={{ marginBottom: 6 }}>
                    <span className="sec-title">Execution Transcript</span>
                    <div className="seg-toggle">
                      <button
                        type="button"
                        className={`seg-btn ${logMode === "chat" ? "active" : ""}`}
                        onClick={() => setLogMode("chat")}
                      >
                        Chat
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${logMode === "raw" ? "active" : ""}`}
                        onClick={() => setLogMode("raw")}
                      >
                        Raw
                      </button>
                    </div>
                  </div>

                  {logMode === "chat" ? (
                    <ChatLogView
                      key={selectedTask.id}
                      turns={selectedTask.chatTurns}
                      agentColor={taskAgentColor}
                    />
                  ) : selectedTask.recentLogs.length > 0 ? (
                    <div className="mono-box">
                      {selectedTask.recentLogs.join("\n")}
                    </div>
                  ) : (
                    <div className="chat-empty">No raw log lines captured.</div>
                  )}
                </div>
              </section>
            ) : (
              <section className="drawer-section">
                <div className="sec-title">Run</div>
                <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
                  No active or recent runs yet. Start a delegation or enable
                  Demo Mode.
                </div>
              </section>
            )}
          </>
        )}
        {panel === "Overview" && !selectedAgent && (
          <p>Show an agent in Settings to inspect its activity.</p>
        )}
        {panel === "Overview" && selectedAgent && (
          <>
            <section className="drawer-section">
              <div className="sec-header">
                <div
                  className="identity"
                  style={
                    { "--hue": tint(selectedAgent) } as React.CSSProperties
                  }
                >
                  <Portrait agent={selectedAgent} />
                  <div>
                    <h2>{selectedAgent.name}</h2>
                    <span>{selectedAgent.role}</span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {selectedAgent.id === employeeOfTheDayId && (
                    <span className="mvp-pill">★ MVP</span>
                  )}
                  <button
                    type="button"
                    className={`watch-btn ${watchingCurrentAgent ? "watching" : ""}`}
                    onClick={() => onToggleWatchAgent(selectedAgent.id)}
                    title="Notify whenever any task for this agent finishes"
                  >
                    {watchingCurrentAgent ? (
                      <BellRing size={11} />
                    ) : (
                      <Bell size={11} />
                    )}
                    {watchingCurrentAgent ? "Watching" : "Watch"}
                  </button>
                </div>
              </div>

              {selectedAgent.progression && (
                <div className="xp-panel">
                  <div className="sec-header">
                    <span
                      style={{
                        fontWeight: 700,
                        fontSize: 11.5,
                        color: "var(--text)",
                      }}
                    >
                      Lv.{selectedAgent.progression.level}{" "}
                      {selectedAgent.progression.title}
                    </span>
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 6 }}
                    >
                      {selectedAgent.progression.streak >= 2 && (
                        <span className="streak-pill">
                          🔥 {selectedAgent.progression.streak}
                        </span>
                      )}
                      <span className="sec-meta">
                        Desk {selectedAgent.progression.deskTier}/4 ·{" "}
                        {selectedAgent.progression.xpInLevel}/
                        {selectedAgent.progression.xpForNextLevel} XP
                      </span>
                    </div>
                  </div>
                  <div className="xp-bar-track">
                    <div
                      className="xp-bar-fill"
                      style={{
                        width: `${Math.max(
                          0,
                          Math.round(
                            (selectedAgent.progression.xpInLevel /
                              Math.max(
                                1,
                                selectedAgent.progression.xpForNextLevel,
                              )) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {selectedTask && (
                <button className="recent-run" onClick={() => setPanel("Run")}>
                  <span>
                    {selectedTask.status === "running"
                      ? "Live run"
                      : "Latest run"}{" "}
                    · {selectedTask.status}
                  </span>
                  <strong>{selectedTask.briefSummary}</strong>
                  <ChevronRight size={17} />
                </button>
              )}
              {selectedAgent.quota && (
                <div className="quota-panel">
                  <div className="sec-header" style={{ marginBottom: 4 }}>
                    <span className="sec-title">Quota &amp; Usage</span>
                    <span className="sec-meta">
                      {selectedAgent.quota.summary}
                    </span>
                  </div>
                  {selectedAgent.quota.windows.map((win, idx) => (
                    <div
                      key={`${win.label}-${idx}`}
                      className="quota-window-row"
                    >
                      <div className="quota-window-head">
                        <span>{win.label}</span>
                        <span
                          className="kv-mono"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {win.remainingPct !== null
                            ? `${win.remainingPct}% left${win.resetsAt ? ` · ${formatResetTime(win.resetsAt)}` : ""}`
                            : win.detail || "N/A"}
                        </span>
                      </div>
                      {win.remainingPct !== null && (
                        <div className="quota-bar-track">
                          <div
                            className="quota-bar-fill"
                            style={{
                              width: `${Math.max(0, win.remainingPct)}%`,
                              background: quotaBarColor(win.remainingPct),
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="kv-grid">
                <span className="kv-label">Auth</span>
                <span className="kv-val">
                  {selectedAgent.authenticated === true
                    ? "Authenticated"
                    : selectedAgent.authenticated === false
                      ? "Not logged in"
                      : "Unknown"}
                </span>

                <span className="kv-label">Version</span>
                <span className="kv-val kv-mono">
                  {selectedAgent.version || "—"}
                </span>

                <span className="kv-label">Lanes</span>
                <span className="kv-val kv-mono">
                  {selectedAgent.lanes.length > 0
                    ? selectedAgent.lanes.join(", ")
                    : "none"}
                </span>

                <span className="kv-label">Stats</span>
                <span className="kv-val kv-mono">
                  {selectedAgent.stats.completed} ok ·{" "}
                  {selectedAgent.stats.failed} fail ·{" "}
                  {selectedAgent.stats.timedOut} timeout
                </span>
              </div>
            </section>
          </>
        )}

        {panel === "Activity" && (
          <section className="drawer-section">
            <div className="sec-header">
              <span className="sec-title">Fleet activity</span>
              <span className="sec-meta">{events.length}</span>
            </div>

            <div className="ledger-list">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  tabIndex={ev.taskId ? 0 : undefined}
                  role={ev.taskId ? "button" : undefined}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && ev.taskId) onSelectTask(ev.taskId);
                  }}
                  className={`ledger-row ${ev.taskId ? "clickable" : ""}`}
                  onClick={() => ev.taskId && onSelectTask(ev.taskId)}
                >
                  <span className="ledger-time">
                    {new Date(ev.timestamp).toLocaleTimeString([], {
                      hour12: false,
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </span>
                  <span
                    style={{
                      color:
                        ev.level === "error"
                          ? "var(--vermilion)"
                          : ev.level === "success"
                            ? "var(--olive)"
                            : "var(--text-sec)",
                    }}
                  >
                    {ev.message}
                  </span>
                </div>
              ))}
              {events.length === 0 && (
                <div style={{ color: "var(--text-muted)", fontSize: 11.5 }}>
                  Watching processes &amp; workspace relay artifacts...
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
};
