import React, { useEffect, useRef, useState } from "react";
import type { AgentInfo, DelegationEdge, DelegationTask } from "../../shared/types";
import { OfficeSceneController } from "./officeEngine";
import { SCENE_H, SCENE_W } from "./sprites";

interface OfficeCanvasProps {
  agents: AgentInfo[];
  edges: DelegationEdge[];
  tasks: DelegationTask[];
  employeeOfTheDayId: string | null;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
}

export const OfficeCanvas: React.FC<OfficeCanvasProps> = ({
  agents,
  edges,
  tasks,
  employeeOfTheDayId,
  selectedAgentId,
  onSelectAgent,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<OfficeSceneController | null>(null);
  const [hoveredAgentId, setHoveredAgentId] = useState<string | null>(null);

  const latestProps = useRef({
    agents,
    edges,
    tasks,
    employeeOfTheDayId,
    selectedAgentId,
    hoveredAgentId,
  });
  latestProps.current = {
    agents,
    edges,
    tasks,
    employeeOfTheDayId,
    selectedAgentId,
    hoveredAgentId,
  };

  useEffect(() => {
    if (!controllerRef.current) {
      controllerRef.current = new OfficeSceneController();
    }
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(320, Math.floor(rect.width * dpr));
      canvas.height = Math.max(240, Math.floor(rect.height * dpr));
    };

    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(container);

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dtMs = now - lastTime;
      lastTime = now;

      const ctx = canvas.getContext("2d");
      if (ctx && controllerRef.current) {
        const cw = canvas.width;
        const ch = canvas.height;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = "#1C1B18";
        ctx.fillRect(0, 0, cw, ch);

        const scale = Math.min(cw / SCENE_W, ch / SCENE_H);
        const ox = (cw - SCENE_W * scale) / 2;
        const oy = (ch - SCENE_H * scale) / 2;

        ctx.setTransform(scale, 0, 0, scale, ox, oy);
        controllerRef.current.render(ctx, {
          ...latestProps.current,
          dtMs,
        });
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      obs.disconnect();
    };
  }, []);

  const toSceneCoords = (evt: React.MouseEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const px = (evt.clientX - rect.left) * dpr;
    const py = (evt.clientY - rect.top) * dpr;
    const scale = Math.min(canvas.width / SCENE_W, canvas.height / SCENE_H);
    const ox = (canvas.width - SCENE_W * scale) / 2;
    const oy = (canvas.height - SCENE_H * scale) / 2;
    return {
      x: (px - ox) / scale,
      y: (py - oy) / scale,
    };
  };

  const handleMouseMove = (evt: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toSceneCoords(evt);
    if (!pt || !controllerRef.current) return;
    const hit = controllerRef.current.hitTestAgent(agents, pt.x, pt.y);
    setHoveredAgentId(hit);
  };

  const handleClick = (evt: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toSceneCoords(evt);
    if (!pt || !controllerRef.current) return;
    const hit = controllerRef.current.hitTestAgent(agents, pt.x, pt.y);
    if (hit) {
      onSelectAgent(hit);
    }
  };

  return (
    <div ref={containerRef} className="canvas-wrapper">
      <canvas
        ref={canvasRef}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
          cursor: hoveredAgentId ? "pointer" : "default",
        }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredAgentId(null)}
        onClick={handleClick}
      />
      <div className="studio-key">
        <span className="key-item">
          <span className="led led-amber" /> Working
        </span>
        <span className="key-item">
          <span className="led led-ochre" /> Handoff
        </span>
        <span className="key-item">
          <span className="led led-olive" /> Ready
        </span>
        <span className="key-item">
          <span className="led led-vermilion" /> Failed
        </span>
        <span className="key-note">· Break Nook = Idle · Low Quota = Sweat</span>
      </div>
    </div>
  );
};
