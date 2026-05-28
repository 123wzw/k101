import { useEffect, useRef } from "react";
import { useMonitorStore } from "@/store/useMonitorStore";
import type { SyscallEvent } from "@/types";

function formatTime(ts: number) {
  const ms = ts / 1e6;
  const d = new Date(ms);
  return d.toLocaleTimeString("zh-CN", { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0");
}

function EventTypeBadge({ type }: { type: SyscallEvent["eventType"] }) {
  const color =
    type === "openat"
      ? "bg-cyan-glow/15 text-cyan-glow border-cyan-glow/30"
      : "bg-orange-500/15 text-orange-400 border-orange-500/30";

  return (
    <span className={`text-xs font-mono px-2 py-0.5 rounded border ${color}`}>
      {type}
    </span>
  );
}

function EventTarget({ event }: { event: SyscallEvent }) {
  if (event.eventType === "openat") {
    return (
      <span className="text-gray-300 text-sm font-mono truncate max-w-[260px] block" title={event.pathname}>
        {event.pathname || "-"}
      </span>
    );
  }
  return (
    <span className="text-gray-300 text-sm font-mono">
      {event.ip || "-"}:{event.port || "-"}
    </span>
  );
}

function CountBadge({ count }: { count: number }) {
  if (count <= 1) {
    return <span className="text-gray-500 text-sm font-mono">1</span>;
  }

  const intensity =
    count >= 1000
      ? "bg-alert-red/20 text-alert-red border-alert-red/30"
      : count >= 100
        ? "bg-yellow-500/15 text-yellow-400 border-yellow-500/30"
        : "bg-cyan-glow/10 text-cyan-glow border-cyan-glow/20";

  return (
    <span className={`text-xs font-mono px-2 py-0.5 rounded border ${intensity}`}>
      {count.toLocaleString()}
    </span>
  );
}

export default function EventTable() {
  const events = useMonitorStore((s) => s.events);
  const filter = useMonitorStore((s) => s.filter);
  const tableRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);

  const filtered = events.filter((e) => {
    if (filter.eventType !== "all" && e.eventType !== filter.eventType) return false;
    if (filter.searchQuery && !e.comm.toLowerCase().includes(filter.searchQuery.toLowerCase()))
      return false;
    return true;
  });

  const newCount = Math.max(0, prevCountRef.current === 0 ? 0 : events.length - prevCountRef.current);

  useEffect(() => {
    prevCountRef.current = events.length;
  }, [events.length]);

  useEffect(() => {
    if (tableRef.current) {
      tableRef.current.scrollTop = 0;
    }
  }, [filtered.length]);

  return (
    <div
      ref={tableRef}
      className="flex-1 overflow-auto rounded-lg border border-white/5"
    >
      <table className="w-full text-left">
        <thead className="sticky top-0 z-10">
          <tr className="bg-dark-card text-xs uppercase tracking-wider text-gray-500 font-sans">
            <th className="px-4 py-3">时间</th>
            <th className="px-4 py-3">进程</th>
            <th className="px-4 py-3">PID</th>
            <th className="px-4 py-3">类型</th>
            <th className="px-4 py-3">目标</th>
            <th className="px-4 py-3 text-center">次数</th>
            <th className="px-4 py-3">容器 ID</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((event, i) => (
            <tr
              key={event.id}
              className={`border-b border-white/5 ${
                i % 2 === 0 ? "bg-transparent" : "bg-dark-row/40"
              } ${i < newCount ? "animate-highlight-fade" : ""} hover:bg-white/[0.03] transition-colors`}
            >
              <td className="px-4 py-2 text-sm font-mono text-gray-400 whitespace-nowrap">
                {formatTime(event.timestamp)}
              </td>
              <td className="px-4 py-2 text-sm font-mono text-white">
                {event.comm}
              </td>
              <td className="px-4 py-2 text-sm font-mono text-gray-400">
                {event.pid}
              </td>
              <td className="px-4 py-2">
                <EventTypeBadge type={event.eventType} />
              </td>
              <td className="px-4 py-2">
                <EventTarget event={event} />
              </td>
              <td className="px-4 py-2 text-center">
                <CountBadge count={event.count} />
              </td>
              <td className="px-4 py-2 text-sm font-mono text-gray-500">
                {event.cgroupId || "-"}
              </td>
            </tr>
          ))}
          {filtered.length === 0 && (
            <tr>
              <td colSpan={7} className="text-center py-12 text-gray-600 font-sans text-sm">
                暂无事件数据
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
