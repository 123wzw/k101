import { FolderOpen, Network, Activity } from "lucide-react";
import { useMonitorStore } from "@/store/useMonitorStore";

const cards = [
  {
    key: "openat" as const,
    label: "Openat 事件",
    icon: FolderOpen,
    getValue: (s: ReturnType<typeof useMonitorStore.getState>["stats"]) => s.openatCount,
  },
  {
    key: "connect" as const,
    label: "Connect 事件",
    icon: Network,
    getValue: (s: ReturnType<typeof useMonitorStore.getState>["stats"]) => s.connectCount,
  },
  {
    key: "processes" as const,
    label: "活跃进程",
    icon: Activity,
    getValue: (s: ReturnType<typeof useMonitorStore.getState>["stats"]) => s.activeProcesses,
  },
];

export default function StatsCards() {
  const stats = useMonitorStore((s) => s.stats);

  return (
    <div className="grid grid-cols-3 gap-4">
      {cards.map((card) => (
        <div
          key={card.key}
          className="bg-dark-card rounded-lg p-5 border border-white/5"
          style={{ boxShadow: "0 0 12px -3px rgba(0, 240, 255, 0.15)" }}
        >
          <div className="flex items-center gap-2 mb-3 text-cyan-glow">
            <card.icon size={18} />
            <span className="text-xs uppercase tracking-wider text-gray-400 font-sans">
              {card.label}
            </span>
          </div>
          <div className="font-mono text-3xl font-bold text-white">
            {card.getValue(stats).toLocaleString()}
          </div>
        </div>
      ))}
    </div>
  );
}
