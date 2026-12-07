import React, { useState } from "react";
import { ChevronDown, ChevronRight, Terminal, Wrench } from "lucide-react";
import type { ChatTurn } from "../../shared/types";

interface ChatLogViewProps {
  turns: ChatTurn[];
  agentColor?: string;
}

export const ChatLogView: React.FC<ChatLogViewProps> = ({ turns, agentColor = "#E87A35" }) => {
  const [expandedPrompt, setExpandedPrompt] = useState(false);

  if (!turns || turns.length === 0) {
    return (
      <div className="chat-empty">No chat transcript parsed yet. Switch to Raw for raw output.</div>
    );
  }

  return (
    <div className="chat-stream">
      {turns.map((turn) => {
        if (turn.role === "prompt") {
          const isLong = turn.content.length > 180 || turn.content.includes("\n");
          const preview =
            isLong && !expandedPrompt
              ? `${turn.content.slice(0, 175).trimEnd()}...`
              : turn.content;
          return (
            <div key={turn.id} className="chat-bubble chat-prompt">
              <button
                type="button"
                className="chat-prompt-head"
                onClick={() => isLong && setExpandedPrompt((v) => !v)}
              >
                <span>PROMPT · {turn.title || "Brief"}</span>
                {isLong && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                    {expandedPrompt ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                    {expandedPrompt ? "Less" : "More"}
                  </span>
                )}
              </button>
              <div className="chat-prompt-body">{preview}</div>
            </div>
          );
        }

        if (turn.role === "tool") {
          const isShell = /bash|shell|exec|command/i.test(turn.toolName || "");
          return (
            <div key={turn.id} className="chat-tool-chip" title={turn.content}>
              {isShell ? <Terminal size={11} /> : <Wrench size={11} />}
              <span className="chat-tool-name">{turn.toolName || "tool"}</span>
              {turn.content !== turn.toolName && (
                <span className="chat-tool-target">{turn.content}</span>
              )}
            </div>
          );
        }

        if (turn.role === "error") {
          return (
            <div key={turn.id} className="chat-bubble chat-error">
              <div className="chat-role-label" style={{ color: "#f3a39e" }}>
                Error
              </div>
              <div className="chat-text">{turn.content}</div>
            </div>
          );
        }

        if (turn.role === "system") {
          return (
            <div key={turn.id} className="chat-system">
              {turn.title ? `${turn.title}: ` : ""}
              {turn.content}
            </div>
          );
        }

        return (
          <div
            key={turn.id}
            className="chat-bubble chat-assistant"
            style={{ borderLeftColor: agentColor }}
          >
            <div className="chat-text">{turn.content}</div>
          </div>
        );
      })}
    </div>
  );
};
