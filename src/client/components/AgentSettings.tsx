import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { AgentInfo } from "../../shared/types";
import { tint } from "../office/sprites";

export function AgentSettings({
  agents,
  hidden,
  change,
  close,
}: {
  agents: AgentInfo[];
  hidden: string[];
  change: (ids: string[]) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="settings"
      ref={dialog}
      onCancel={close}
      aria-labelledby="settings-title"
    >
      <div className="sec-header">
        <h2 id="settings-title">Visible CLI agents</h2>
        <button className="btn" aria-label="Close settings" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <p>
        Choose which agents appear in this browser. Hiding a tool keeps it
        running and preserves its history and alerts.
      </p>
      {agents.map((a) => (
        <label key={a.id}>
          <span className="led" style={{ background: tint(a) }} />
          {a.name}
          <code>{a.binary}</code>
          <input
            type="checkbox"
            checked={!hidden.includes(a.id)}
            onChange={(e) =>
              change(
                e.target.checked
                  ? hidden.filter((id) => id !== a.id)
                  : [...hidden, a.id],
              )
            }
          />
        </label>
      ))}
      <footer>
        <button className="btn" onClick={() => change([])}>
          Show all
        </button>
        <button className="btn btn-amber" onClick={close}>
          Done
        </button>
      </footer>
    </dialog>
  );
}
