import React, { useState } from "react";
import { Bell, BellRing } from "lucide-react";
import type { AgentInfo, DelegationTask, FleetLane, MonitorEvent } from "../../shared/types";
import { ChatLogView } from "./ChatLogView";

interface InspectorPanelProps {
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

function ledClass(state: AgentInfo["state"]): string {
  switch (state) {
    case "working":
      return "led led-amber";
    case "reading":
      return "led led-olive";
    case "delegating":
      return "led led-ochre";
    case "error":
      return "led led-vermilion";
    case "idle":
      return "led led-muted";
    default:
      return "led led-muted";
  }
}

function terseState(agent: AgentInfo): { label: string; cls: string } {
  if (agent.state === "error") return { label: "err", cls: "err" };
  if (agent.state === "delegating") return { label: "orch", cls: "orch" };
  if (agent.state === "working" || agent.state === "reading") {
    return { label: `${Math.max(1, agent.stats.active)}⚡`, cls: "run" };
  }
  if (!agent.installed) return { label: "off", cls: "" };
  if (agent.quota && agent.quota.primaryRemainingPct !== null) {
    return { label: `${agent.quota.primaryRemainingPct}%`, cls: quotaToneClass(agent.quota.primaryRemainingPct) };
  }
  return { label: "idle", cls: "" };
}

function quotaToneClass(pct: number | null): string {
  if (pct === null) return "";
  if (pct <= 20) return "err";
  if (pct <= 50) return "orch";
  return "ok";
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

function formatDuration(ms: number | null, startedAt: string, status: DelegationTask["status"]): string {
  const effective =
    status === "running" ? Math.max(0, Date.now() - Date.parse(startedAt)) : ms ?? 0;
  if (effective < 1000) return `${effective}ms`;
  const s = Math.round(effective / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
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
  const watchingCurrentTask = selectedTask ? isWatchingTask(selectedTask.id) : false;
  const watchingCurrentAgent = selectedAgent ? isWatchingAgent(selectedAgent.id) : false;

  const taskAgentColor =
    agents.find((a) => a.id === selectedTask?.agentId)?.color ||
    selectedAgent?.color ||
    "#E87A35";

  return (
    <aside className="inspector">
      <div className="inspector-scroll">
        {/* Section 1: FLEET */}
        <section className="drawer-section">
          <div className="sec-header">
            <span className="sec-title">FLEET ({agents.length})</span>
            <span className="sec-meta">{lanes.length} lanes</span>
          </div>

          <div className="agent-roster">
            {agents.map((agent) => {
              const st = terseState(agent);
              const pct = agent.quota?.primaryRemainingPct ?? null;
              return (
                <button
                  key={agent.id}
                  type="button"
                  className={`roster-tile ${selectedAgent?.id === agent.id ? "selected" : ""}`}
                  onClick={() => onSelectAgent(agent.id)}
                  title={`${agent.progression ? `Lv.${agent.progression.level} ${agent.progression.title} · ` : ""}${agent.quota?.summary || agent.statusText}`}
                >
                  <div className="roster-tile-top">
                    <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                      <span className={ledClass(agent.state)} />
                      <span className="roster-name">{agent.name}</span>
                    </span>
                    <span className={`roster-state ${st.cls}`}>{st.label}</span>
                  </div>
                  {pct !== null && (
                    <div className="quota-mini-track">
                      <div
                        className="quota-mini-fill"
                        style={{
                          width: `${Math.max(4, pct)}%`,
                          background: quotaBarColor(pct),
                        }}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <hr className="drawer-rule" />

        {/* Section 2: SELECTED RUN */}
        {selectedTask ? (
          <section className="drawer-section">
            <div className="sec-header">
              <span className="sec-title">
                SELECTED RUN ·{" "}
                {selectedTask.parentAgentId
                  ? `${selectedTask.parentAgentId} → ${selectedTask.agentId}`
                  : selectedTask.agentId}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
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
                    {watchingCurrentTask ? <BellRing size={11} /> : <Bell size={11} />}
                    {watchingCurrentTask ? "Watching" : "Notify"}
                  </button>
                )}
                <span
                  className={`badge ${
                    selectedTask.status === "completed"
                      ? "badge-ok"
                      : selectedTask.status === "running"
                        ? "badge-run"
                        : selectedTask.status === "timeout" || selectedTask.status === "stalled"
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
              <span className="kv-val kv-mono" title={selectedTask.workdir || undefined}>
                {selectedTask.repoName || selectedTask.workdir || "—"}
              </span>

              <span className="kv-label">Exit / Time</span>
              <span className="kv-val kv-mono">
                {selectedTask.exitCode !== null ? `exit ${selectedTask.exitCode} · ` : ""}
                {formatDuration(selectedTask.durationMs, selectedTask.startedAt, selectedTask.status)}
              </span>

              {selectedTask.lane && (
                <>
                  <span className="kv-label">Lane</span>
                  <span className="kv-val kv-mono">{selectedTask.lane}</span>
                </>
              )}

              {selectedTask.touchedFiles.length > 0 && (
                <>
                  <span className="kv-label">Touched</span>
                  <span className="kv-val kv-mono">
                    {selectedTask.touchedFiles.length} file
                    {selectedTask.touchedFiles.length === 1 ? "" : "s"} modified
                  </span>
                </>
              )}
            </div>

            {selectedTask.errorMessage && (
              <div className="error-box">
                <div className="error-box-title">
                  Failure Diagnostic
                  {selectedTask.exitCode !== null ? ` · Exit ${selectedTask.exitCode}` : ""}
                </div>
                <div className="error-box-body">{selectedTask.errorMessage}</div>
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
                <ChatLogView turns={selectedTask.chatTurns} agentColor={taskAgentColor} />
              ) : selectedTask.recentLogs.length > 0 ? (
                <div className="mono-box">{selectedTask.recentLogs.join("\n")}</div>
              ) : (
                <div className="chat-empty">No raw log lines captured.</div>
              )}
            </div>
          </section>
        ) : (
          <section className="drawer-section">
            <div className="sec-title">SELECTED RUN</div>
            <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
              No active or recent runs yet. Start a delegation or enable Demo Mode.
            </div>
          </section>
        )}

        {/* Section 3: EMPLOYEE QUOTA & DETAILS */}
        {selectedAgent && (
          <>
            <hr className="drawer-rule" />
            <section className="drawer-section">
              <div className="sec-header">
                <span className="sec-title">EMPLOYEE · {selectedAgent.name}</span>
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
                    {watchingCurrentAgent ? <BellRing size={11} /> : <Bell size={11} />}
                    {watchingCurrentAgent ? "Watching" : "Watch"}
                  </button>
                </div>
              </div>

              {selectedAgent.progression && (
                <div className="xp-panel">
                  <div className="sec-header">
                    <span style={{ fontWeight: 700, fontSize: 11.5, color: "var(--text)" }}>
                      Lv.{selectedAgent.progression.level} {selectedAgent.progression.title}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {selectedAgent.progression.streak >= 2 && (
                        <span className="streak-pill">🔥 {selectedAgent.progression.streak}</span>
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
                          4,
                          Math.round(
                            (selectedAgent.progression.xpInLevel /
                              Math.max(1, selectedAgent.progression.xpForNextLevel)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {selectedAgent.quota && (
                <div className="quota-panel">
                  <div className="sec-header" style={{ marginBottom: 4 }}>
                    <span className="sec-title">Quota &amp; Usage</span>
                    <span className="sec-meta">{selectedAgent.quota.summary}</span>
                  </div>
                  {selectedAgent.quota.windows.map((win, idx) => (
                    <div key={`${win.label}-${idx}`} className="quota-window-row">
                      <div className="quota-window-head">
                        <span>{win.label}</span>
                        <span className="kv-mono" style={{ color: "var(--text-muted)" }}>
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
                              width: `${Math.max(3, win.remainingPct)}%`,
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
                      : "CLI default"}
                </span>

                <span className="kv-label">Version</span>
                <span className="kv-val kv-mono">{selectedAgent.version || "—"}</span>

                <span className="kv-label">Lanes</span>
                <span className="kv-val kv-mono">
                  {selectedAgent.lanes.length > 0 ? selectedAgent.lanes.join(", ") : "none"}
                </span>

                <span className="kv-label">Stats</span>
                <span className="kv-val kv-mono">
                  {selectedAgent.stats.completed} ok · {selectedAgent.stats.failed} fail ·{" "}
                  {selectedAgent.stats.timedOut} timeout
                </span>
              </div>
            </section>
          </>
        )}

        <hr className="drawer-rule" />

        {/* Section 4: ACTIVITY LEDGER */}
        <section className="drawer-section">
          <div className="sec-header">
            <span className="sec-title">ACTIVITY LEDGER</span>
            <span className="sec-meta">{events.length}</span>
          </div>

          <div className="ledger-list">
            {events.slice(0, 14).map((ev) => (
              <div
                key={ev.id}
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
                        ? "#f3a39e"
                        : ev.level === "success"
                          ? "#8cc89a"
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
      </div>
    </aside>
  );
};
