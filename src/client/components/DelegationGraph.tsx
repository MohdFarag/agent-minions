import React, { useMemo, useState } from "react";
import type { AgentInfo, DelegationEdge, DelegationTask } from "../../shared/types";

interface DelegationGraphProps {
  agents: AgentInfo[];
  edges: DelegationEdge[];
  tasks: DelegationTask[];
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onSelectAgent: (agentId: string) => void;
}

export const DelegationGraph: React.FC<DelegationGraphProps> = ({
  agents,
  edges,
  tasks,
  selectedTaskId,
  onSelectTask,
  onSelectAgent,
}) => {
  const [activeOnly, setActiveOnly] = useState(false);

  const visibleEdges = useMemo(() => {
    const filtered = activeOnly ? edges.filter((e) => e.status === "running") : edges;
    return filtered.slice(0, 24);
  }, [edges, activeOnly]);

  const nodes = useMemo(() => {
    const hasUserEdge = visibleEdges.some((e) => e.fromAgentId === "user");
    const list: Array<{
      id: string;
      name: string;
      color: string;
      state: string;
      active: number;
      completed: number;
      failed: number;
    }> = agents.map((a) => ({
      id: a.id,
      name: a.name,
      color: a.color,
      state: a.state,
      active: a.stats.active,
      completed: a.stats.completed,
      failed: a.stats.failed + a.stats.timedOut,
    }));
    if (hasUserEdge) {
      list.unshift({
        id: "user",
        name: "Terminal / User",
        color: "#9E9587",
        state: "idle",
        active: 0,
        completed: 0,
        failed: 0,
      });
    }

    const w = 920;
    const h = 480;
    const cx = w / 2;
    const cy = h / 2;
    const rx = 330;
    const ry = 175;

    return list.map((node, i) => {
      const angle = (i / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2;
      return {
        ...node,
        x: list.length === 1 ? cx : cx + Math.cos(angle) * rx,
        y: list.length === 1 ? cy : cy + Math.sin(angle) * ry,
      };
    });
  }, [agents, visibleEdges]);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const edgeOffsets = useMemo(() => {
    const counts = new Map<string, number>();
    return visibleEdges.map((edge) => {
      const pair = [edge.fromAgentId, edge.toAgentId].sort().join("::");
      const idx = counts.get(pair) || 0;
      counts.set(pair, idx + 1);
      return idx;
    });
  }, [visibleEdges]);

  return (
    <div className="scroll-pane">
      <div className="graph-wrap">
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <div>
            <strong style={{ fontSize: 13.5 }}>Cross-AI Delegation Graph</strong>
            <span style={{ marginLeft: 10, color: "var(--text-muted)" }}>
              Click any edge to inspect the brief, touched files, or error logs
            </span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className={`btn ${!activeOnly ? "btn-amber" : ""}`}
              onClick={() => setActiveOnly(false)}
            >
              All Recent ({edges.length})
            </button>
            <button
              type="button"
              className={`btn ${activeOnly ? "btn-amber" : ""}`}
              onClick={() => setActiveOnly(true)}
            >
              Active Only ({edges.filter((e) => e.status === "running").length})
            </button>
          </div>
        </div>

        <div className="graph-svg-card">
          <svg viewBox="0 0 920 480" style={{ width: "100%", height: "auto", display: "block" }}>
            <defs>
              <marker id="arrow-run" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#D99B38" />
              </marker>
              <marker id="arrow-ok" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#5BA36C" />
              </marker>
              <marker id="arrow-err" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#D94B43" />
              </marker>
            </defs>

            {visibleEdges.map((edge, idx) => {
              const from = nodeById.get(edge.fromAgentId);
              const to = nodeById.get(edge.toAgentId);
              if (!from || !to) return null;

              const offsetIdx = edgeOffsets[idx];
              const dx = to.x - from.x;
              const dy = to.y - from.y;
              const len = Math.max(1, Math.hypot(dx, dy));
              const nx = -dy / len;
              const ny = dx / len;
              const curve = (offsetIdx % 2 === 0 ? 1 : -1) * (24 + Math.floor(offsetIdx / 2) * 28);

              const pad = 42;
              const x1 = from.x + (dx / len) * pad;
              const y1 = from.y + (dy / len) * (pad * 0.65);
              const x2 = to.x - (dx / len) * pad;
              const y2 = to.y - (dy / len) * (pad * 0.65);
              const mx = (x1 + x2) / 2 + nx * curve;
              const my = (y1 + y2) / 2 + ny * curve;

              const isRunning = edge.status === "running";
              const isOk = edge.status === "completed";
              const stroke = isRunning ? "#D99B38" : isOk ? "#5BA36C" : "#D94B43";
              const marker = isRunning ? "url(#arrow-run)" : isOk ? "url(#arrow-ok)" : "url(#arrow-err)";
              const selected = selectedTaskId === edge.taskId;
              const task = taskById.get(edge.taskId);
              const label = `${edge.label}${task?.status ? ` (${task.status})` : ""}`;

              return (
                <g
                  key={edge.id}
                  style={{ cursor: "pointer" }}
                  onClick={() => onSelectTask(edge.taskId)}
                >
                  <path
                    d={`M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`}
                    fill="none"
                    stroke={stroke}
                    strokeOpacity={selected ? 1 : isRunning ? 0.95 : 0.6}
                    strokeWidth={selected ? 3.5 : isRunning ? 2.5 : 1.75}
                    className={isRunning ? "edge-running" : undefined}
                    markerEnd={marker}
                  />
                  <g transform={`translate(${(x1 + 2 * mx + x2) / 4}, ${(y1 + 2 * my + y2) / 4})`}>
                    <rect
                      x={-52}
                      y={-10}
                      width={104}
                      height={20}
                      rx={3}
                      fill={selected ? "#2E2B26" : "#1C1B18"}
                      stroke={stroke}
                      strokeWidth={selected ? 1.5 : 1}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#F5EFE6"
                      fontSize="10"
                      fontFamily="ui-monospace, monospace"
                    >
                      {label.length > 17 ? `${label.slice(0, 15)}..` : label}
                    </text>
                  </g>
                </g>
              );
            })}

            {nodes.map((node) => {
              const stroke =
                node.state === "error"
                  ? "#D94B43"
                  : node.state === "delegating"
                    ? "#D99B38"
                    : node.state === "working" || node.state === "reading"
                      ? "#E87A35"
                      : node.color;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  style={{ cursor: "pointer" }}
                  onClick={() => node.id !== "user" && onSelectAgent(node.id)}
                >
                  <rect
                    x={-68}
                    y={-28}
                    width={136}
                    height={56}
                    rx={5}
                    fill="#25231F"
                    stroke={stroke}
                    strokeWidth={2}
                  />
                  <circle cx={-50} cy={-8} r={5} fill={node.color} />
                  <text x={-38} y={-4} fill="#F5EFE6" fontSize="12" fontWeight="700">
                    {node.name}
                  </text>
                  <text
                    x={0}
                    y={14}
                    textAnchor="middle"
                    fill="#9E9587"
                    fontSize="10"
                    fontFamily="ui-monospace, monospace"
                  >
                    {node.active} run · {node.completed} ok · {node.failed} err
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {visibleEdges.length === 0 && (
          <div className="mono-box" style={{ color: "var(--text-muted)" }}>
            No delegation edges recorded yet. Run any *-delegate skill or enable Demo Mode to
            visualize live parent → worker handoffs.
          </div>
        )}
      </div>
    </div>
  );
};
