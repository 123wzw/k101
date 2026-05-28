import { create } from "zustand";
import type { SyscallEvent, StatsData, FilterState } from "@/types";

const MAX_EVENTS = 500;

interface MonitorState {
  events: SyscallEvent[];
  stats: StatsData;
  filter: FilterState;
  connectionStatus: "connected" | "disconnected" | "reconnecting";
  addEvent: (event: SyscallEvent) => void;
  addAggregatedEvents: (events: SyscallEvent[]) => void;
  updateStats: (stats: StatsData) => void;
  setFilter: (filter: Partial<FilterState>) => void;
  setConnectionStatus: (status: "connected" | "disconnected" | "reconnecting") => void;
  clearEvents: () => void;
}

export const useMonitorStore = create<MonitorState>((set) => ({
  events: [],
  stats: { openatCount: 0, connectCount: 0, activeProcesses: 0, uptime: 0 },
  filter: { eventType: "all", searchQuery: "" },
  connectionStatus: "disconnected",

  addEvent: (event) =>
    set((state) => ({
      events: [event, ...state.events].slice(0, MAX_EVENTS),
    })),

  addAggregatedEvents: (batch) =>
    set((state) => ({
      events: [...batch, ...state.events].slice(0, MAX_EVENTS),
    })),

  updateStats: (stats) => set({ stats }),

  setFilter: (filter) =>
    set((state) => ({
      filter: { ...state.filter, ...filter },
    })),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),

  clearEvents: () => set({ events: [] }),
}));
