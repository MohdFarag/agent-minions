import { useCallback, useEffect, useRef, useState } from "react";
import type { NotificationAlert } from "../../shared/types";

export type NotificationMode = "watched" | "failures" | "all";

interface NotificationSettings {
  enabled: boolean;
  sound: boolean;
  mode: NotificationMode;
  watchedTaskIds: string[];
  watchedAgents: string[];
}

const STORAGE_KEY = "agent-minions:notifications:v1";

const DEFAULT_SETTINGS: NotificationSettings = {
  enabled: true,
  sound: true,
  mode: "failures",
  watchedTaskIds: [],
  watchedAgents: [],
};

function loadSettings(): NotificationSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<NotificationSettings>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
      sound: typeof parsed.sound === "boolean" ? parsed.sound : true,
      mode:
        parsed.mode === "watched" || parsed.mode === "failures" || parsed.mode === "all"
          ? parsed.mode
          : "failures",
      watchedTaskIds: Array.isArray(parsed.watchedTaskIds) ? parsed.watchedTaskIds : [],
      watchedAgents: Array.isArray(parsed.watchedAgents) ? parsed.watchedAgents : [],
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function playChime(ok: boolean): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = ok ? [523.25, 659.25] : [392.0, 293.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.08, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.19);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    // Audio blocked before user interaction
  }
}

export function useNotifications() {
  const [settings, setSettings] = useState<NotificationSettings>(loadSettings);
  const [toasts, setToasts] = useState<NotificationAlert[]>([]);
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== "undefined" ? Notification.permission : "denied",
  );

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleAlert = useCallback((alert: NotificationAlert) => {
    const s = settingsRef.current;
    if (!s.enabled) return;

    const isTest = alert.taskId === "test-notification";
    const alertTaskIds = [alert.taskId, ...(alert.relatedTaskIds ?? [])];
    const isWatched =
      alertTaskIds.some((id) => s.watchedTaskIds.includes(id)) ||
      s.watchedAgents.includes(alert.agentId);
    const isFailure = alert.status !== "completed";

    const shouldNotify =
      isTest ||
      s.mode === "all" ||
      (s.mode === "failures" && (isFailure || isWatched)) ||
      (s.mode === "watched" && isWatched);

    if (!shouldNotify) return;

    setToasts((prev) => [alert, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== alert.id));
    }, 7500);

    if (s.sound) {
      playChime(!isFailure);
    }

    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(alert.title, {
          body: alert.body,
          tag: alert.taskId,
        });
      } catch {
        // ignore browser notification errors
      }
    }
  }, []);

  const requestBrowserPermission = useCallback(async () => {
    if (typeof Notification === "undefined") return;
    const res = await Notification.requestPermission();
    setPermission(res);
  }, []);

  const toggleWatchTask = useCallback((taskId: string) => {
    setSettings((prev) => {
      const exists = prev.watchedTaskIds.includes(taskId);
      return {
        ...prev,
        watchedTaskIds: exists
          ? prev.watchedTaskIds.filter((id) => id !== taskId)
          : [...prev.watchedTaskIds, taskId],
      };
    });
  }, []);

  const toggleWatchAgent = useCallback((agentId: string) => {
    setSettings((prev) => {
      const exists = prev.watchedAgents.includes(agentId);
      return {
        ...prev,
        watchedAgents: exists
          ? prev.watchedAgents.filter((id) => id !== agentId)
          : [...prev.watchedAgents, agentId],
      };
    });
  }, []);

  const isWatchingTask = useCallback(
    (taskId: string) => settings.watchedTaskIds.includes(taskId),
    [settings.watchedTaskIds],
  );

  const isWatchingAgent = useCallback(
    (agentId: string) => settings.watchedAgents.includes(agentId),
    [settings.watchedAgents],
  );

  const setEnabled = useCallback((enabled: boolean) => {
    setSettings((prev) => ({ ...prev, enabled }));
  }, []);

  const setSound = useCallback((sound: boolean) => {
    setSettings((prev) => ({ ...prev, sound }));
  }, []);

  const setMode = useCallback((mode: NotificationMode) => {
    setSettings((prev) => ({ ...prev, mode }));
  }, []);

  const triggerTestNotification = useCallback(async () => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      const res = await Notification.requestPermission();
      setPermission(res);
    }
    await fetch("/api/notifications/test", { method: "POST" });
  }, []);

  return {
    settings,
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
    setMode,
    requestBrowserPermission,
    triggerTestNotification,
  };
}
