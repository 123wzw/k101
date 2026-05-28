import { Search, Filter } from "lucide-react";
import { useMonitorStore } from "@/store/useMonitorStore";

export default function FilterBar() {
  const filter = useMonitorStore((s) => s.filter);
  const setFilter = useMonitorStore((s) => s.setFilter);

  return (
    <div className="flex items-center gap-3">
      <div className="relative">
        <Filter
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
        />
        <select
          value={filter.eventType}
          onChange={(e) =>
            setFilter({ eventType: e.target.value as "all" | "openat" | "connect" })
          }
          className="bg-dark-card border border-white/10 text-sm text-gray-300 rounded-lg pl-8 pr-8 py-2 appearance-none cursor-pointer focus:outline-none focus:border-cyan-glow transition-colors font-sans"
        >
          <option value="all">全部事件</option>
          <option value="openat">openat</option>
          <option value="connect">connect</option>
        </select>
      </div>

      <div className="relative flex-1 max-w-xs">
        <Search
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
        />
        <input
          type="text"
          placeholder="搜索进程名..."
          value={filter.searchQuery}
          onChange={(e) => setFilter({ searchQuery: e.target.value })}
          className="w-full bg-dark-card border border-white/10 text-sm text-gray-300 rounded-lg pl-8 pr-3 py-2 placeholder-gray-600 focus:outline-none focus:border-cyan-glow transition-colors font-sans"
        />
      </div>
    </div>
  );
}
