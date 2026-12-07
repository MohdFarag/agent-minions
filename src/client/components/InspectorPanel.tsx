import React from "react";
import type { AgentInfo, DelegationTask, FleetLane, MonitorEvent } from "../../shared/types";

interface InspectorPanelProps {
  agents: AgentInfo[];
  lanes: FleetLane[];
  selectedAgent: AgentInfo | null;
  selectedTask: DelegationTask | null;
  events: MonitorEvent[];
  onSelectAgent: (agentId: string) => void;
  onSelectTask: (taskId: string) => void;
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
  if (agent.stats.completed > 0 && agent.state === "idle") {
    return { label: "idle", cls: "" };
  }
  if (!agent.installed) return { label: "off", cls: "" };
  return { label: "idle", cls: "" };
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
  selectedAgent,
  selectedTask,
  events,
  onSelectAgent,
  onSelectTask,
}) => {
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
              return (
                <button
                  key={agent.id}
                  type="button"
                  className={`roster-tile ${selectedAgent?.id === agent.id ? "selected" : ""}`}
                  onClick={() => onSelectAgent(agent.id)}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                    <span className={ledClass(agent.state)} />
                    <span className="roster-name">{agent.name}</span>
                  </span>
                  <span className={`roster-state ${st.cls}`}>{st.label}</span>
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
                <div className="mono-box" style={{ maxHeight: 84 }}>
                  {selectedTask.touchedFiles.join("\n")}
                </div>
              </div>
            )}

            {selectedTask.recentLogs.length > 0 && (
              <div>
                <div className="sec-title" style={{ marginBottom: 4 }}>
                  Log Tail
                </div>
                <div className="mono-box">{selectedTask.recentLogs.join("\n")}</div>
              </div>
            )}
          </section>
        ) : (
          <section className="drawer-section">
            <div className="sec-title">SELECTED RUN</div>
            <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
              No active or recent runs yet. Start a delegation or enable Demo Mode.
            </div>
          </section>
        )}

        {/* Section 3: EMPLOYEE DETAILS */}
        {selectedAgent && (
          <>
            <hr className="drawer-rule" />
            <section className="drawer-section">
              <div className="sec-header">
                <span className="sec-title">EMPLOYEE · {selectedAgent.name}</span>
                <span className="sec-meta">{selectedAgent.version || "—"}</span>
              </div>
              <div className="kv-grid">
                <span className="kv-label">Auth</span>
                <span className="kv-val">
                  {selectedAgent.authenticated === true
                    ? "Authenticated"
                    : selectedAgent.authenticated === false
                      ? "Not logged in"
                      : "CLI default"}
                </span>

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
