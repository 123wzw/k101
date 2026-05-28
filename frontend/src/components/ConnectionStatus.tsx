import { useMonitorStore } from "@/store/useMonitorStore";

const statusConfig = {
  connected: { color: "bg-emerald-500", text: "已连接" },
  disconnected: { color: "bg-alert-red", text: "已断开" },
  reconnecting: { color: "bg-yellow-500", text: "重连中" },
};

export default function ConnectionStatus() {
  const connectionStatus = useMonitorStore((s) => s.connectionStatus);
  const config = statusConfig[connectionStatus];

  return (
    <div className="flex items-center gap-2">
      <span className={`w-2 h-2 rounded-full ${config.color} animate-pulse`} />
      <span className="text-xs font-sans text-gray-400">{config.text}</span>
    </div>
  );
}
