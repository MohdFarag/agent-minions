import { useEffect, useRef, useState } from "react";
import type { AgentInfo, DelegationEdge } from "../../shared/types";
import { hit, OfficeSceneController } from "./officeEngine";
import { SCENE_W, sceneHeight } from "./sprites";

interface Props {
  agents: AgentInfo[];
  edges: DelegationEdge[];
  employeeOfTheDayId: string | null;
  selectedAgentId: string | null;
  onSelectAgent: (id: string) => void;
}

export function OfficeCanvas(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const controller = useRef<OfficeSceneController | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const height = sceneHeight(props.agents.length);
  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext("2d")!;
    const engine = (controller.current ??= new OfficeSceneController());
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number;
    function paint() {
      if (!document.hidden) {
        const scale = Math.min(canvas.width / SCENE_W, canvas.height / height);
        c.resetTransform();
        c.clearRect(0, 0, canvas.width, canvas.height);
        c.setTransform(
          scale,
          0,
          0,
          scale,
          (canvas.width - scale * SCENE_W) / 2,
          (canvas.height - scale * height) / 2,
        );
        c.imageSmoothingEnabled = false;
        engine.render(
          c,
          props.agents,
          props.edges,
          props.selectedAgentId,
          hover,
          props.employeeOfTheDayId,
          motion.matches ? 0 : performance.now(),
        );
      }
    }
    function restart() {
      clearInterval(timer);
      paint();
      if (!motion.matches) timer = window.setInterval(paint, 65);
    }
    const obs = new ResizeObserver(() => {
      const ratio = Math.min(2, devicePixelRatio);
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      paint();
    });
    obs.observe(canvas);
    motion.addEventListener("change", restart);
    document.addEventListener("visibilitychange", restart);
    restart();
    return () => {
      clearInterval(timer);
      obs.disconnect();
      motion.removeEventListener("change", restart);
      document.removeEventListener("visibilitychange", restart);
    };
  }, [props, height, hover]);
  function target(e: React.MouseEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const scale = Math.min(r.width / SCENE_W, r.height / height);
    return hit(
      props.agents,
      (e.clientX - r.left - r.width / 2) / scale + 240,
      (e.clientY - r.top - r.height / 2) / scale + height / 2,
    );
  }
  const agent = props.agents.find((a) => a.id === hover);
  return (
    <div className="canvas-wrapper">
      <canvas
        ref={ref}
        aria-label="Studio floor. Select an agent here or in the fleet list."
        title={agent ? agent.name + " · " + agent.statusText : undefined}
        style={{ cursor: hover ? "pointer" : "default" }}
        onMouseMove={(e) => setHover(target(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const id = target(e);
          if (id) props.onSelectAgent(id);
        }}
      />
      <div className="studio-key">
        {["Idle", "Working", "Handoff", "Failed", "Offline"].map((label, i) => (
          <span key={label} className="key-item">
            <span
              className="led"
              style={{
                background: [
                  "#68e5bc",
                  "#ffc960",
                  "#c69aff",
                  "#ff676d",
                  "#a79db5",
                ][i],
              }}
            />
            {label}
          </span>
        ))}
        <span className="key-note">Select a desk to inspect its runs</span>
      </div>
    </div>
  );
}
