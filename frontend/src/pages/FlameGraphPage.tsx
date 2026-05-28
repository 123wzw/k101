import { useState, useEffect, useCallback } from "react";
import { RefreshCw, Trash2, Loader2 } from "lucide-react";
import NavHeader from "@/components/NavHeader";
import FlameGraph from "@/components/FlameGraph";

type EventType = "all" | "openat" | "connect";

export default function FlameGraphPage() {
  const [data, setData] = useState("");
  const [eventType, setEventType] = useState<EventType>("all");
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (eventType !== "all") {
        params.set("type", eventType);
      }
      const res = await fetch(`/api/flamegraph?${params.toString()}`);
      if (res.ok) {
        const text = await res.text();
        setData(text);
        setLastUpdated(new Date());
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [eventType]);

  const handleReset = async () => {
    try {
      await fetch("/api/flamegraph/reset", { method: "POST" });
      setData("");
      setLastUpdated(null);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchData]);

  const btnClass = (active: boolean) =>
    `px-3 py-1.5 text-sm rounded-lg border transition-all ${
      active
        ? "bg-cyan-glow/15 text-cyan-glow border-cyan-glow/30"
        : "bg-transparent text-gray-400 border-white/10 hover:border-white/20 hover:text-white"
    }`;

  return (
    <div className="min-h-screen bg-dark-bg text-white font-sans flex flex-col">
      <NavHeader />

      <main className="flex-1 flex flex-col gap-4 p-6 overflow-hidden">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-semibold font-sans">调用栈火焰图</h2>
            {lastUpdated && (
              <span className="text-xs text-gray-500 font-sans">
                最后更新: {lastUpdated.toLocaleTimeString("zh-CN", { hour12: false })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 mr-2">
              <button
                className={btnClass(eventType === "all")}
                onClick={() => setEventType("all")}
              >
                全部
              </button>
              <button
                className={btnClass(eventType === "openat")}
                onClick={() => setEventType("openat")}
              >
                openat
              </button>
              <button
                className={btnClass(eventType === "connect")}
                onClick={() => setEventType("connect")}
              >
                connect
              </button>
            </div>

            <button
              className="p-2 rounded-lg border border-white/10 hover:border-white/20 text-gray-400 hover:text-white transition-all"
              onClick={fetchData}
              disabled={loading}
              title="刷新"
            >
              {loading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <RefreshCw size={16} />
              )}
            </button>

            <button
              className="p-2 rounded-lg border border-white/10 hover:border-alert-red/30 text-gray-400 hover:text-alert-red transition-all"
              onClick={handleReset}
              title="重置数据"
            >
              <Trash2 size={16} />
            </button>

            <label className="flex items-center gap-2 ml-2 text-sm text-gray-400 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-cyan-glow"
              />
              <span className="font-sans">自动刷新</span>
            </label>
          </div>
        </div>

        <div className="flex-1 overflow-hidden">
          <FlameGraph data={data} width={1200} height={600} />
        </div>
      </main>
    </div>
  );
}
