import { NavLink } from "react-router-dom";
import { Shield, Flame, Table } from "lucide-react";
import ConnectionStatus from "@/components/ConnectionStatus";

export default function NavHeader() {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-sans transition-all ${
      isActive
        ? "bg-cyan-glow/10 text-cyan-glow border border-cyan-glow/30"
        : "text-gray-400 hover:text-white hover:bg-white/5 border border-transparent"
    }`;

  return (
    <header className="flex items-center justify-between px-6 py-4 border-b border-white/5">
      <div className="flex items-center gap-8">
        <div className="flex items-center gap-3">
          <Shield size={24} className="text-cyan-glow" />
          <h1 className="text-lg font-semibold tracking-wide font-sans text-white">
            eBPF Monitor
          </h1>
        </div>
        <nav className="flex items-center gap-2">
          <NavLink to="/" className={linkClass}>
            <Table size={16} />
            <span>实时事件</span>
          </NavLink>
          <NavLink to="/flamegraph" className={linkClass}>
            <Flame size={16} />
            <span>火焰图</span>
          </NavLink>
        </nav>
      </div>
      <ConnectionStatus />
    </header>
  );
}
