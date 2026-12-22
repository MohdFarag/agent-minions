import { AgentSettings } from "./components/AgentSettings";
import { preference, readHidden, visibleFleet } from "./visibility";
import React, { useMemo, useState } from "react";
import {
  Moon,
  Sun,
  PanelRightClose,
  PanelRightOpen,
  Settings,
  Network,
  History,
  Armchair,
  AlertTriangle,
  Bell,
  BellOff,
  Play,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { DelegationGraph } from "./components/DelegationGraph";
import { InspectorPanel, type Panel } from "./components/InspectorPanel";
import { RunHistoryTable } from "./components/RunHistoryTable";
import { useMonitorSocket } from "./hooks/useMonitorSocket";
import {
  useNotifications,
  type NotificationMode,
} from "./hooks/useNotifications";
import { OfficeCanvas } from "./office/OfficeCanvas";

type ViewTab = "office" | "graph" | "history";

export const App: React.FC = () => {
  const {
    settings: notifySettings,
    toasts,
    permission,
    handleAlert,
    dismissToast,
    toggleWatchTask,
    toggleWatchAgent,
    isWatchingTask,
    isWatchingAgent,
    setEnabled,
    setSound,
    setDesktop,
    setMode,
    requestBrowserPermission,
    triggerTestNotification,
  } = useNotifications();

  const {
    snapshot: raw,
    connected,
    toggleDemo,
    triggerDemo,
    refreshFleet,
  } = useMonitorSocket({
    onNotification: handleAlert,
  });

  const [settings, setSettings] = useState(false);
  const [hidden, setHidden] = useState(readHidden);
  const snapshot = useMemo(
    () => raw && visibleFleet(raw, hidden),
    [raw, hidden],
  );
  const changeVisibility = (ids: string[]) => {
    setHidden(ids);
    setSelectedTaskId(null);
    try {
      localStorage.setItem(preference, JSON.stringify(ids));
    } catch {}
  };
  const [panel, setPanel] = useState<Panel>("Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem("studio-theme") === "day";
    } catch {
      return false;
    }
  });
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<ViewTab>("office");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>("agy");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [notifyMenuOpen, setNotifyMenuOpen] = useState(false);

  const alertMenu = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    function close(e: MouseEvent) {
      if (!alertMenu.current?.contains(e.target as Node))
        setNotifyMenuOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setNotifyMenuOpen(false);
    }
    if (notifyMenuOpen) {
      document.addEventListener("mousedown", close);
      document.addEventListener("keydown", escape);
    }
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [notifyMenuOpen]);

  const selectedAgent = useMemo(() => {
    if (!snapshot || snapshot.agents.length === 0) return null;
    return (
      snapshot.agents.find((a) => a.id === selectedAgentId) ||
      snapshot.agents[0]
    );
  }, [snapshot, selectedAgentId]);

  const selectedTask = useMemo(() => {
    if (!snapshot || snapshot.tasks.length === 0) return null;
    if (selectedTaskId) {
      const exact = snapshot.tasks.find((t) => t.id === selectedTaskId);
      if (exact) return exact;
    }
    if (selectedAgent?.currentTaskId) {
      const current = snapshot.tasks.find(
        (t) => t.id === selectedAgent.currentTaskId,
      );
      if (current) return current;
    }
    if (selectedAgent) {
      const byAgent = snapshot.tasks.find(
        (t) =>
          t.agentId === selectedAgent.id ||
          t.parentAgentId === selectedAgent.id,
      );
      if (byAgent) return byAgent;
    }
    return null;
  }, [snapshot, selectedTaskId, selectedAgent]);

  const handleSelectAgent = (agentId: string) => {
    setCollapsed(false);
    setPanel("Overview");
    setSelectedAgentId(agentId);
    setSelectedTaskId(null);
  };

  const handleSelectTask = (taskId: string) => {
    setCollapsed(false);
    setPanel("Run");
    setSelectedTaskId(taskId);
    const task = snapshot?.tasks.find((t) => t.id === taskId);
    if (task) setSelectedAgentId(task.agentId);
  };

  if (!snapshot || !raw) {
    return (
      <div
        className="app-shell"
        style={{ display: "grid", placeItems: "center" }}
      >
        <div style={{ textAlign: "center", color: "var(--text-muted)" }}>
          <div
            style={{
              fontSize: 15,
              fontWeight: 700,
              color: "var(--text)",
              marginBottom: 6,
            }}
          >
            Connecting to agent-minions...
          </div>
          <div>Scanning local AI CLI fleet &amp; delegation relays</div>
        </div>
      </div>
    );
  }

  const watchedCount =
    notifySettings.watchedTaskIds.length + notifySettings.watchedAgents.length;

  return (
    <div className="app-shell" data-theme={light ? "day" : "night"}>
      <header className="topbar">
        <div className="brand">
          <div className="mascot-tile" aria-hidden="true">
            <span className="mascot-eye left" />
            <span className="mascot-eye right" />
          </div>
          <span className="brand-wordmark">Agent Minions</span>
          <span className={`live-indicator ${connected ? "" : "off"}`}>
            <span
              className={`led ${connected ? "led-olive" : "led-vermilion"}`}
            />
            {connected ? "LIVE" : "RECONNECT"}
          </span>
        </div>

        <nav className="nav-tabs" aria-label="Workspace views">
          <button
            type="button"
            className={`nav-tab ${tab === "office" ? "active" : ""}`}
            onClick={() => setTab("office")}
          >
            <Armchair size={16} /> Studio
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "graph" ? "active" : ""}`}
            onClick={() => setTab("graph")}
          >
            <Network size={16} /> Graph
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "history" ? "active" : ""}`}
            onClick={() => setTab("history")}
          >
            <History size={16} /> History ({snapshot.tasks.length})
          </button>
        </nav>

        <div className="topbar-right">
          <div className="toolbar-actions">
            <button
              className="btn icon-action"
              title={light ? "Dark theme" : "Light theme"}
              aria-label={light ? "Dark theme" : "Light theme"}
              onClick={() => {
                setLight(!light);
                try {
                  localStorage.setItem("studio-theme", light ? "night" : "day");
                } catch {}
              }}
            >
              {light ? <Moon size={17} /> : <Sun size={17} />}
            </button>
            <div ref={alertMenu} style={{ position: "relative" }}>
              <button
                type="button"
                className="btn"
                aria-expanded={notifyMenuOpen}
                onClick={() => setNotifyMenuOpen((o) => !o)}
                title="Configure end-of-process alerts"
              >
                {notifySettings.enabled ? (
                  <Bell size={12} />
                ) : (
                  <BellOff size={12} />
                )}
                Alerts{watchedCount > 0 ? ` (${watchedCount})` : ""}
              </button>

              {notifyMenuOpen && (
                <div className="notify-popover">
                  <div className="sec-header" style={{ marginBottom: 8 }}>
                    <span className="sec-title">Run notifications</span>
                    <button
                      type="button"
                      className="chat-expand-btn"
                      aria-label="Close alerts"
                      onClick={() => setNotifyMenuOpen(false)}
                    >
                      <X size={12} />
                    </button>
                  </div>

                  <label className="notify-row">
                    <span>Enable alerts</span>
                    <input
                      type="checkbox"
                      checked={notifySettings.enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                    />
                  </label>

                  <label className="notify-row">
                    <span>Audio chime</span>
                    <input
                      type="checkbox"
                      checked={notifySettings.sound}
                      onChange={(e) => setSound(e.target.checked)}
                    />
                  </label>

                  {permission === "granted" && (
                    <label className="notify-row">
                      Desktop popups
                      <input
                        type="checkbox"
                        checked={notifySettings.desktop}
                        onChange={(e) => setDesktop(e.target.checked)}
                      />
                    </label>
                  )}
                  <div className="notify-row">
                    <span>Notify for</span>
                    <select
                      className="select-input"
                      aria-label="Notify for"
                      style={{ padding: "3px 6px", fontSize: 11 }}
                      value={notifySettings.mode}
                      onChange={(e) =>
                        setMode(e.target.value as NotificationMode)
                      }
                    >
                      <option value="watched">Watched runs and agents</option>
                      <option value="failures">Failures + watched</option>
                      <option value="all">All finished runs</option>
                    </select>
                  </div>

                  <p>
                    Sessions without a reported result appear quietly in
                    Activity.
                  </p>
                  {permission === "denied" && (
                    <p>Desktop notifications are blocked in this browser.</p>
                  )}
                  <div className="notify-actions">
                    {permission === "default" &&
                      typeof Notification !== "undefined" && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void requestBrowserPermission()}
                        >
                          Enable desktop
                        </button>
                      )}
                    <button
                      type="button"
                      className="btn btn-amber"
                      disabled={!notifySettings.enabled}
                      onClick={triggerTestNotification}
                    >
                      Test Alert
                    </button>
                  </div>
                </div>
              )}
            </div>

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
              disabled={refreshing}
              aria-label="Refresh"
              onClick={async () => {
                setRefreshing(true);
                try {
                  await refreshFleet();
                } finally {
                  setRefreshing(false);
                }
              }}
              title="Re-probe installed AI CLIs, quotas, and fleet lanes"
            >
              <RefreshCw size={16} className={refreshing ? "spinning" : ""} />
            </button>
            <button
              className="btn"
              title="Agent settings"
              aria-label="Agent settings"
              onClick={() => {
                setNotifyMenuOpen(false);
                setSettings(true);
              }}
            >
              <Settings size={16} />
            </button>
          </div>
        </div>
      </header>
      {settings && (
        <AgentSettings
          agents={raw.agents.filter((a) => a.role !== "Custom Agent")}
          hidden={hidden}
          change={changeVisibility}
          close={() => setSettings(false)}
        />
      )}

      <div className={"main-layout" + (collapsed ? " expanded" : "")}>
        <main className="workspace-pane">
          <div className="view-heading">
            <h1>
              {
                {
                  office: "Studio floor",
                  graph: "Delegation graph",
                  history: "Run history",
                }[tab]
              }
            </h1>
            <span className="task-count">
              <i className="led led-amber" />
              {snapshot.summary.activeTasks} active
            </span>
            <span className="totals">
              {snapshot.summary.completedTasks} completed ·{" "}
              {snapshot.summary.failedTasks} failed
            </span>
            <button
              className="btn icon-action"
              aria-label={collapsed ? "Show inspector" : "Hide inspector"}
              title={collapsed ? "Show inspector" : "Hide inspector"}
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? (
                <PanelRightOpen size={17} />
              ) : (
                <PanelRightClose size={17} />
              )}
            </button>
          </div>
          <ErrorBoundary label="This view" resetKey={tab}>
            {tab === "office" && !snapshot.agents.length && (
              <div className="empty-office">
                <h2>No agents visible</h2>
                <button className="btn" onClick={() => setSettings(true)}>
                  Choose agents
                </button>
              </div>
            )}
            {tab === "office" && snapshot.agents.length > 0 && (
              <OfficeCanvas
                agents={snapshot.agents}
                edges={snapshot.edges}
                employeeOfTheDayId={snapshot.employeeOfTheDayId}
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
                isWatchingTask={isWatchingTask}
                onToggleWatchTask={toggleWatchTask}
              />
            )}
          </ErrorBoundary>
        </main>

        {!collapsed && (
          <ErrorBoundary label="The inspector" resetKey={`${panel}:${selectedAgent?.id}:${selectedTask?.id}`}>
            <InspectorPanel
              panel={panel}
              setPanel={setPanel}
              agents={snapshot.agents}
              lanes={snapshot.lanes}
              employeeOfTheDayId={snapshot.employeeOfTheDayId}
              selectedAgent={selectedAgent}
              selectedTask={selectedTask}
              events={snapshot.events}
              onSelectAgent={handleSelectAgent}
              onSelectTask={handleSelectTask}
              isWatchingTask={isWatchingTask}
              onToggleWatchTask={toggleWatchTask}
              isWatchingAgent={isWatchingAgent}
              onToggleWatchAgent={toggleWatchAgent}
            />
          </ErrorBoundary>
        )}
      </div>

      {/* Floating End-of-Process Notification Toasts */}
      {toasts.length > 0 && (
        <div className="toast-stack">
          {toasts.map((toast) => {
            const isErr = toast.status !== "completed";
            return (
              <div
                key={toast.id}
                className={`toast-card ${isErr ? "err" : "ok"}`}
                onClick={() => {
                  if (toast.taskId !== "test-notification") {
                    const task = raw.tasks.find((t) => t.id === toast.taskId);
                    if (task && hidden.includes(task.agentId))
                      changeVisibility(
                        hidden.filter((id) => id !== task.agentId),
                      );
                    handleSelectTask(toast.taskId);
                    if (task) setSelectedAgentId(task.agentId);
                  }
                  dismissToast(toast.id);
                }}
              >
                <div className="toast-head">
                  <span className="toast-title">{toast.title}</span>
                  <button
                    type="button"
                    className="chat-expand-btn"
                    aria-label="Close alerts"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissToast(toast.id);
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="toast-body">{toast.body}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
