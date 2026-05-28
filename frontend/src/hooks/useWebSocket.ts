import { useEffect, useRef, useCallback } from "react";
import { useMonitorStore } from "@/store/useMonitorStore";
import type { WSMessage, SyscallEvent, StatsData } from "@/types";

const WS_URL = "ws://localhost:8080/api/events/ws";
const RECONNECT_INTERVAL = 3000;

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addEvent = useMonitorStore((s) => s.addEvent);
  const addAggregatedEvents = useMonitorStore((s) => s.addAggregatedEvents);
  const updateStats = useMonitorStore((s) => s.updateStats);
  const setConnectionStatus = useMonitorStore((s) => s.setConnectionStatus);

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnectionStatus("connected");
    };

    ws.onmessage = (event) => {
      try {
        const msg: WSMessage = JSON.parse(event.data);
        if (msg.type === "event" && msg.data && !Array.isArray(msg.data)) {
          addEvent(msg.data as SyscallEvent);
        } else if (msg.type === "aggregated" && Array.isArray(msg.data)) {
          addAggregatedEvents(msg.data as SyscallEvent[]);
        } else if (msg.type === "stats" && msg.data && !Array.isArray(msg.data)) {
          updateStats(msg.data as StatsData);
        }
      } catch {
        // ignore parse errors
      }
    };

    ws.onclose = () => {
      setConnectionStatus("disconnected");
      reconnectTimerRef.current = setTimeout(() => {
        setConnectionStatus("reconnecting");
        connect();
      }, RECONNECT_INTERVAL);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [addEvent, addAggregatedEvents, updateStats, setConnectionStatus]);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  return useMonitorStore((s) => s.connectionStatus);
}
