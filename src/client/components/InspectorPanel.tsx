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

function stateDotClass(state: AgentInfo["state"]): string {
  switch (state) {
    case "working":
      return "dot dot-blue";
    case "reading":
      return "dot dot-amber";
    case "delegating":
      return "dot dot-purple";
    case "error":
      return "dot dot-red";
    case "idle":
      return "dot dot-green";
    default:
      return "dot dot-muted";
  }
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
        {/* Agent Roster */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Fleet Roster ({agents.length})</span>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {lanes.length} lanes configured
            </span>
          </div>
          <div className="agent-roster">
            {agents.map((agent) => (
              <button
                key={agent.id}
                type="button"
                className={`roster-chip ${selectedAgent?.id === agent.id ? "selected" : ""}`}
                onClick={() => onSelectAgent(agent.id)}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                  <span className={stateDotClass(agent.state)} />
                  <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {agent.name}
                  </span>
                </span>
                <span style={{ fontSize: 10, fontFamily: "var(--mono)", color: "var(--text-muted)" }}>
                  {agent.stats.active > 0 ? `${agent.stats.active}⚡` : agent.state}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Selected Agent Details */}
        {selectedAgent && (
          <div className="card">
            <div className="card-header">
              <span className="card-title">Employee Inspector</span>
              <span
                className={`badge ${
                  selectedAgent.state === "error"
                    ? "badge-err"
                    : selectedAgent.installed
                      ? "badge-ok"
                      : "badge-muted"
                }`}
              >
                {selectedAgent.state}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 4,
                  background: selectedAgent.color,
                  display: "inline-block",
                }}
              />
              <strong style={{ fontSize: 14 }}>{selectedAgent.name}</strong>
              <span style={{ color: "var(--text-muted)", fontSize: 11 }}>{selectedAgent.role}</span>
            </div>

            <div className="kv-grid">
              <span className="kv-label">Status</span>
              <span className="kv-val">{selectedAgent.statusText}</span>

              <span className="kv-label">Auth</span>
              <span className="kv-val">
                {selectedAgent.authenticated === true
                  ? "Authenticated"
                  : selectedAgent.authenticated === false
                    ? "Not logged in"
                    : "Unknown / CLI default"}
              </span>

              <span className="kv-label">Version</span>
              <span className="kv-val" style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                {selectedAgent.version || "—"}
              </span>

              <span className="kv-label">Binary</span>
              <span
                className="kv-val"
                style={{ fontFamily: "var(--mono)", fontSize: 11 }}
                title={selectedAgent.path || undefined}
              >
                {selectedAgent.path || "Not found on PATH"}
              </span>

              <span className="kv-label">Lanes</span>
              <span className="kv-val">
                {selectedAgent.lanes.length > 0 ? (
                  selectedAgent.lanes.map((l) => (
                    <span key={l} className="badge badge-muted" style={{ marginRight: 4 }}>
                      {l}
                    </span>
                  ))
                ) : (
                  <span style={{ color: "var(--text-dim)" }}>none</span>
                )}
              </span>

              <span className="kv-label">Stats</span>
              <span className="kv-val" style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                {selectedAgent.stats.completed} ok · {selectedAgent.stats.failed} fail ·{" "}
                {selectedAgent.stats.timedOut} timeout
              </span>
            </div>
          </div>
        )}

        {/* Selected Task Inspector */}
        {selectedTask && (
          <div className="card">
            <div className="card-header">
              <span className="card-title">Task &amp; Delegation Trace</span>
              <span
                className={`badge ${
                  selectedTask.status === "completed"
                    ? "badge-ok"
                    : selectedTask.status === "running"
                      ? "badge-run"
                      : "badge-err"
                }`}
              >
                {selectedTask.status}
              </span>
            </div>

            <div style={{ fontWeight: 600, marginBottom: 8 }}>{selectedTask.briefSummary}</div>

            <div className="kv-grid" style={{ marginBottom: 10 }}>
              <span className="kv-label">Flow</span>
              <span className="kv-val" style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                {selectedTask.parentAgentId
                  ? `${selectedTask.parentAgentId} → ${selectedTask.agentId}`
                  : selectedTask.agentId}
              </span>

              <span className="kv-label">Lane / Model</span>
              <span className="kv-val" style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                {selectedTask.lane || "—"} · {selectedTask.model || "default"}
                {selectedTask.effort ? ` (${selectedTask.effort})` : ""}
              </span>

              <span className="kv-label">Workdir</span>
              <span
                className="kv-val"
                style={{ fontFamily: "var(--mono)", fontSize: 11 }}
                title={selectedTask.workdir || undefined}
              >
                {selectedTask.workdir || "—"}
              </span>

              {selectedTask.exitCode !== null && (
                <>
                  <span className="kv-label">Exit Code</span>
                  <span className="kv-val" style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                    {selectedTask.exitCode}
                  </span>
                </>
              )}
            </div>

            {selectedTask.errorMessage && (
              <div style={{ marginBottom: 10 }}>
                <div className="card-title" style={{ marginBottom: 4, color: "#fca5a5" }}>
                  Failure Diagnostic
                </div>
                <div className="error-box">{selectedTask.errorMessage}</div>
              </div>
            )}

            {selectedTask.touchedFiles.length > 0 && (
              <div style={{ marginBottom: 10 }}>
                <div className="card-title" style={{ marginBottom: 4 }}>
                  Touched Files ({selectedTask.touchedFiles.length})
                </div>
                <div className="mono-box" style={{ maxHeight: 90 }}>
                  {selectedTask.touchedFiles.join("\n")}
                </div>
              </div>
            )}

            {selectedTask.recentLogs.length > 0 && (
              <div>
                <div className="card-title" style={{ marginBottom: 4 }}>
                  Live Log Tail
                </div>
                <div className="mono-box">{selectedTask.recentLogs.join("\n")}</div>
              </div>
            )}
          </div>
        )}

        {/* Live Event Timeline */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Live Event Feed</span>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{events.length} events</span>
          </div>
          <div className="timeline-list">
            {events.slice(0, 18).map((ev) => (
              <div
                key={ev.id}
                className="timeline-item"
                style={{ cursor: ev.taskId ? "pointer" : "default" }}
                onClick={() => ev.taskId && onSelectTask(ev.taskId)}
              >
                <span className="timeline-time">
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
                        ? "#fca5a5"
                        : ev.level === "success"
                          ? "#86efac"
                          : "var(--text)",
                  }}
                >
                  {ev.message}
                </span>
              </div>
            ))}
            {events.length === 0 && (
              <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
                Watching processes &amp; relay artifacts...
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
