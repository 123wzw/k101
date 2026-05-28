export interface SyscallEvent {
  id: number;
  timestamp: number;
  pid: number;
  comm: string;
  eventType: "openat" | "connect";
  pathname: string;
  ip: string;
  port: number;
  cgroupId: number;
  count: number;
}

export interface StatsData {
  openatCount: number;
  connectCount: number;
  activeProcesses: number;
  uptime: number;
}

export interface WSMessage {
  type: "event" | "stats" | "connected" | "aggregated";
  data: SyscallEvent | StatsData | SyscallEvent[] | null;
}

export interface FilterState {
  eventType: "all" | "openat" | "connect";
  searchQuery: string;
}
