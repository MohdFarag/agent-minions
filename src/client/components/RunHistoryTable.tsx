import React, { useMemo, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import type { AgentInfo, DelegationTask, TaskStatus } from "../../shared/types";

interface RunHistoryTableProps {
  tasks: DelegationTask[];
  agents: AgentInfo[];
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  isWatchingTask: (taskId: string) => boolean;
  onToggleWatchTask: (taskId: string) => void;
}

function formatDuration(ms: number | null, startedAt: string, status: TaskStatus): string {
  const effective =
    status === "running" ? Math.max(0, Date.now() - Date.parse(startedAt)) : ms ?? 0;
  if (effective < 1000) return `${effective}ms`;
  const s = Math.round(effective / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

function statusBadgeClass(status: TaskStatus): string {
  if (status === "completed") return "badge badge-ok";
  if (status === "running") return "badge badge-run";
  if (status === "timeout" || status === "stalled") return "badge badge-warn";
  return "badge badge-err";
}

export const RunHistoryTable: React.FC<RunHistoryTableProps> = ({
  tasks,
  agents,
  selectedTaskId,
  onSelectTask,
  isWatchingTask,
  onToggleWatchTask,
}) => {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [agentFilter, setAgentFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (agentFilter !== "all" && t.agentId !== agentFilter && t.parentAgentId !== agentFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.briefSummary.toLowerCase().includes(q) ||
        t.agentId.toLowerCase().includes(q) ||
        (t.parentAgentId || "").toLowerCase().includes(q) ||
        (t.lane || "").toLowerCase().includes(q) ||
        (t.repoName || "").toLowerCase().includes(q) ||
        (t.errorMessage || "").toLowerCase().includes(q)
      );
    });
  }, [tasks, query, statusFilter, agentFilter]);

  return (
    <div className="scroll-pane">
      <div className="filter-bar">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            className="search-input"
            style={{ width: 250 }}
            placeholder="Search briefs, lanes, repos, errors..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            className="select-input"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="running">Running</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="timeout">Timeout</option>
            <option value="stalled">Stalled</option>
            <option value="unavailable">Unavailable</option>
          </select>
          <select
            className="select-input"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
          >
            <option value="all">All agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <span style={{ color: "var(--text-muted)", fontFamily: "var(--mono)", fontSize: 11 }}>
          Showing {filtered.length} of {tasks.length} runs
        </span>
      </div>

      <div className="table-panel">
        <table className="history-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>Flow</th>
              <th>Lane</th>
              <th>Repo</th>
              <th>Task</th>
              <th>Model</th>
              <th>Duration</th>
              <th>Files</th>
              <th style={{ width: 42 }}>Alert</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((task) => {
              const watching = isWatchingTask(task.id);
              return (
                <tr
                  key={task.id} tabIndex={0} onKeyDown={e=>{if(e.key==="Enter" && e.target===e.currentTarget)onSelectTask(task.id)}}
                  className={selectedTaskId === task.id ? "selected-row" : undefined}
                  onClick={() => onSelectTask(task.id)}
                >
                  <td>
                    <span className={statusBadgeClass(task.status)}>{task.status}</span>
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: 11, whiteSpace: "nowrap" }}>
                    {task.parentAgentId ? `${task.parentAgentId} → ${task.agentId}` : task.agentId}
                  </td>
                  <td>
                    {task.lane ? (
                      <span className="badge badge-muted">{task.lane}</span>
                    ) : (
                      <span style={{ color: "var(--text-dim)" }}>—</span>
                    )}
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                    {task.repoName || <span style={{ color: "var(--text-dim)" }}>—</span>}
                  </td>
                  <td style={{ maxWidth: 300 }}>
                    <div>{task.briefSummary}</div>
                    {task.errorMessage && (
                      <div style={{ color: "var(--vermilion)", fontSize: 11, marginTop: 3 }}>
                        {task.errorMessage.slice(0, 120)}
                      </div>
                    )}
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--text-muted)" }}>
                    {task.model || "default"}
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: 11, whiteSpace: "nowrap" }}>
                    {formatDuration(task.durationMs, task.startedAt, task.status)}
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                    {task.touchedFiles.length > 0 ? task.touchedFiles.length : "—"}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {task.status === "running" && (
                      <button
                        type="button"
                        className={`watch-btn ${watching ? "watching" : ""}`}
                        onClick={() => onToggleWatchTask(task.id)}
                        title={watching ? "Watching end of run" : "Notify when finished"}
                      >
                        {watching ? <BellRing size={12} /> : <Bell size={12} />}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} style={{ textAlign: "center", padding: 28, color: "var(--text-muted)" }}>
                  No matching tasks found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
