import React, { useMemo, useState } from "react";
import {
  Activity,
  GitFork,
  History,
  Monitor,
  Play,
  RefreshCw,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import { DelegationGraph } from "./components/DelegationGraph";
import { InspectorPanel } from "./components/InspectorPanel";
import { RunHistoryTable } from "./components/RunHistoryTable";
import { useMonitorSocket } from "./hooks/useMonitorSocket";
import { OfficeCanvas } from "./office/OfficeCanvas";

type ViewTab = "office" | "graph" | "history";

export const App: React.FC = () => {
  const { snapshot, connected, toggleDemo, triggerDemo, refreshFleet } = useMonitorSocket();
  const [tab, setTab] = useState<ViewTab>("office");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>("claude");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const selectedAgent = useMemo(() => {
    if (!snapshot || snapshot.agents.length === 0) return null;
    return (
      snapshot.agents.find((a) => a.id === selectedAgentId) || snapshot.agents[0]
    );
  }, [snapshot, selectedAgentId]);

  const selectedTask = useMemo(() => {
    if (!snapshot || snapshot.tasks.length === 0) return null;
    if (selectedTaskId) {
      const exact = snapshot.tasks.find((t) => t.id === selectedTaskId);
      if (exact) return exact;
    }
    if (selectedAgent?.currentTaskId) {
      const current = snapshot.tasks.find((t) => t.id === selectedAgent.currentTaskId);
      if (current) return current;
    }
    if (selectedAgent) {
      const byAgent = snapshot.tasks.find(
        (t) => t.agentId === selectedAgent.id || t.parentAgentId === selectedAgent.id,
      );
      if (byAgent) return byAgent;
    }
    return snapshot.tasks[0];
  }, [snapshot, selectedTaskId, selectedAgent]);

  const handleSelectAgent = (agentId: string) => {
    setSelectedAgentId(agentId);
    setSelectedTaskId(null);
  };

  const handleSelectTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    const task = snapshot?.tasks.find((t) => t.id === taskId);
    if (task) setSelectedAgentId(task.agentId);
  };

  if (!snapshot) {
    return (
      <div className="app-shell" style={{ display: "grid", placeItems: "center" }}>
        <div style={{ textAlign: "center", color: "var(--text-muted)" }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>
            Connecting to Agent Minions...
          </div>
          <div>Scanning local AI CLI fleet &amp; delegation relays</div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">AM</div>
          <div>
            <div className="brand-title">Agent Minions</div>
            <div className="brand-sub">
              2D AI Fleet Office &amp; Delegation Monitor ·{" "}
              <span style={{ color: connected ? "#86efac" : "#fca5a5" }}>
                {connected ? "WS Live" : "Reconnecting"}
              </span>
            </div>
          </div>
        </div>

        <div className="kpi-strip">
          <div className="kpi-pill">
            <span className="dot dot-green" />
            Ready{" "}
            <strong>
              {snapshot.summary.readyAgents}/{snapshot.summary.totalAgents}
            </strong>
          </div>
          <div className="kpi-pill">
            <span className="dot dot-blue" />
            Running <strong>{snapshot.summary.activeTasks}</strong>
          </div>
          <div className="kpi-pill">
            <span className="dot dot-purple" />
            Delegations <strong>{snapshot.summary.activeDelegations}</strong>
          </div>
          <div className="kpi-pill">
            <span className="dot dot-green" />
            Done <strong>{snapshot.summary.completedTasks}</strong>
          </div>
          <div className="kpi-pill">
            <span className="dot dot-red" />
            Failed <strong>{snapshot.summary.failedTasks}</strong>
          </div>
        </div>

        <div className="toolbar-actions">
          <button
            type="button"
            className={`btn ${snapshot.demoMode ? "btn-demo-on" : ""}`}
            onClick={() => void toggleDemo()}
          >
            <Sparkles size={14} />
            {snapshot.demoMode ? "Demo Mode: ON" : "Demo Mode"}
          </button>

          {snapshot.demoMode && (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void triggerDemo("chain")}
                title="Spawn simulated delegation chain"
              >
                <Play size={14} />
                Simulate Work
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void triggerDemo("failure")}
                title="Simulate a failed delegation"
              >
                <AlertTriangle size={14} />
                Simulate Error
              </button>
            </>
          )}

          <button
            type="button"
            className="btn"
            onClick={() => void refreshFleet()}
            title="Re-probe installed AI CLIs and fleet lanes"
          >
            <RefreshCw size={14} />
            Refresh Fleet
          </button>
        </div>
      </header>

      <div className="main-layout">
        <main className="workspace-pane">
          <div className="view-tabs">
            <div className="tab-group">
              <button
                type="button"
                className={`tab-btn ${tab === "office" ? "active" : ""}`}
                onClick={() => setTab("office")}
              >
                <Monitor size={14} />
                2D Office
              </button>
              <button
                type="button"
                className={`tab-btn ${tab === "graph" ? "active" : ""}`}
                onClick={() => setTab("graph")}
              >
                <GitFork size={14} />
                Delegation Graph
              </button>
              <button
                type="button"
                className={`tab-btn ${tab === "history" ? "active" : ""}`}
                onClick={() => setTab("history")}
              >
                <History size={14} />
                Run History ({snapshot.tasks.length})
              </button>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text-muted)", fontSize: 11 }}>
              <Activity size={13} />
              <span>
                {snapshot.lanes.length > 0
                  ? `Lanes: ${snapshot.lanes.map((l) => `${l.name}→${l.implementer}`).join(" · ")}`
                  : "No delegate-skills fleet config detected"}
              </span>
            </div>
          </div>

          {tab === "office" && (
            <OfficeCanvas
              agents={snapshot.agents}
              edges={snapshot.edges}
              tasks={snapshot.tasks}
              selectedAgentId={selectedAgent?.id ?? null}
              onSelectAgent={handleSelectAgent}
            />
          )}

          {tab === "graph" && (
            <DelegationGraph
              agents={snapshot.agents}
              edges={snapshot.edges}
              tasks={snapshot.tasks}
              selectedTaskId={selectedTask?.id ?? null}
              onSelectTask={handleSelectTask}
              onSelectAgent={handleSelectAgent}
            />
          )}

          {tab === "history" && (
            <RunHistoryTable
              tasks={snapshot.tasks}
              agents={snapshot.agents}
              selectedTaskId={selectedTask?.id ?? null}
              onSelectTask={handleSelectTask}
            />
          )}
        </main>

        <InspectorPanel
          agents={snapshot.agents}
          lanes={snapshot.lanes}
          selectedAgent={selectedAgent}
          selectedTask={selectedTask}
          events={snapshot.events}
          onSelectAgent={handleSelectAgent}
          onSelectTask={handleSelectTask}
        />
      </div>
    </div>
  );
};
