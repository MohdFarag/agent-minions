import { useCallback, useEffect, useRef, useState } from "react";
import type { MonitorSnapshot, NotificationAlert } from "../../shared/types";

export function useMonitorSocket(options: {
  onNotification?: (alert: NotificationAlert) => void;
} = {}) {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const onNotificationRef = useRef(options.onNotification);
  onNotificationRef.current = options.onNotification;

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch("/api/snapshot");
      if (res.ok) {
        const data = (await res.json()) as MonitorSnapshot;
        setSnapshot(data);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!unmounted) setConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data) as {
            type?: string;
            payload?: MonitorSnapshot | NotificationAlert;
          };
          if (parsed.type === "snapshot" && parsed.payload) {
            setSnapshot(parsed.payload as MonitorSnapshot);
          } else if (parsed.type === "notification" && parsed.payload) {
            onNotificationRef.current?.(parsed.payload as NotificationAlert);
          }
        } catch {
          // ignore malformed msg
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        reconnectTimer.current = window.setTimeout(connect, 1500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    void fetchSnapshot();
    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [fetchSnapshot]);

  const toggleDemo = useCallback(async (enabled?: boolean) => {
    const res = await fetch("/api/demo/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const data = (await res.json()) as { snapshot?: MonitorSnapshot };
      if (data.snapshot) setSnapshot(data.snapshot);
    }
  }, []);

  const triggerDemo = useCallback(async (scenario: "success" | "failure" | "chain" = "success") => {
    const res = await fetch("/api/demo/trigger", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario }),
    });
    if (res.ok) {
      const data = (await res.json()) as { snapshot?: MonitorSnapshot };
      if (data.snapshot) setSnapshot(data.snapshot);
    }
  }, []);

  const refreshFleet = useCallback(async () => {
    const res = await fetch("/api/fleet/refresh", { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as MonitorSnapshot;
      setSnapshot(data);
    }
  }, []);

  return {
    snapshot,
    connected,
    toggleDemo,
    triggerDemo,
    refreshFleet,
  };
}
