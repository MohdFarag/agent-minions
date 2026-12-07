import React, { useMemo, useState } from "react";
import { AlertTriangle, Play, RefreshCw, Sparkles } from "lucide-react";
import { DelegationGraph } from "./components/DelegationGraph";
import { InspectorPanel } from "./components/InspectorPanel";
import { RunHistoryTable } from "./components/RunHistoryTable";
import { useMonitorSocket } from "./hooks/useMonitorSocket";
import { OfficeCanvas } from "./office/OfficeCanvas";

type ViewTab = "office" | "graph" | "history";

export const App: React.FC = () => {
  const { snapshot, connected, toggleDemo, triggerDemo, refreshFleet } = useMonitorSocket();
  const [tab, setTab] = useState<ViewTab>("office");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>("agy");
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
          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>
            Connecting to agent-minions...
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
          <div className="mascot-tile" aria-hidden="true">
            <span className="mascot-eye left" />
            <span className="mascot-eye right" />
          </div>
          <span className="brand-wordmark">agent-minions</span>
          <span className={`live-indicator ${connected ? "" : "off"}`}>
            <span className={`led ${connected ? "led-olive" : "led-vermilion"}`} />
            {connected ? "LIVE" : "RECONNECT"}
          </span>
        </div>

        <nav className="nav-tabs" aria-label="Workspace views">
          <button
            type="button"
            className={`nav-tab ${tab === "office" ? "active" : ""}`}
            onClick={() => setTab("office")}
          >
            Studio
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "graph" ? "active" : ""}`}
            onClick={() => setTab("graph")}
          >
            Delegation Graph
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "history" ? "active" : ""}`}
            onClick={() => setTab("history")}
          >
            Run History ({snapshot.tasks.length})
          </button>
        </nav>

        <div className="topbar-right">
          <div className="inline-ledger">
            <span>
              {snapshot.summary.readyAgents} ready
            </span>
            {" · "}
            <span className={snapshot.summary.activeTasks > 0 ? "run-count" : ""}>
              {snapshot.summary.activeTasks} active
            </span>
            {" · "}
            <span className={snapshot.summary.failedTasks > 0 ? "err-count" : ""}>
              {snapshot.summary.failedTasks} failed
            </span>
          </div>

          <div className="toolbar-actions">
            <button
              type="button"
              className={`btn ${snapshot.demoMode ? "btn-demo-on" : ""}`}
              onClick={() => void toggleDemo()}
            >
              <Sparkles size={12} />
              {snapshot.demoMode ? "Demo: ON" : "Demo"}
            </button>

            {snapshot.demoMode && (
              <>
                <button
                  type="button"
                  className="btn btn-amber"
                  onClick={() => void triggerDemo("chain")}
                  title="Spawn simulated delegation chain"
                >
                  <Play size={12} />
                  Sim Work
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void triggerDemo("failure")}
                  title="Simulate a failed delegation"
                >
                  <AlertTriangle size={12} />
                  Sim Error
                </button>
              </>
            )}

            <button
              type="button"
              className="btn"
              onClick={() => void refreshFleet()}
              title="Re-probe installed AI CLIs and fleet lanes"
            >
              <RefreshCw size={12} />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <div className="main-layout">
        <main className="workspace-pane">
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
