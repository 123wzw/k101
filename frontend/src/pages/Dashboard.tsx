import { useWebSocket } from "@/hooks/useWebSocket";
import StatsCards from "@/components/StatsCards";
import FilterBar from "@/components/FilterBar";
import EventTable from "@/components/EventTable";
import NavHeader from "@/components/NavHeader";

export default function Dashboard() {
  useWebSocket();

  return (
    <div className="min-h-screen bg-dark-bg text-white font-sans flex flex-col">
      <NavHeader />

      <main className="flex-1 flex flex-col gap-4 p-6 overflow-hidden">
        <StatsCards />
        <FilterBar />
        <EventTable />
      </main>
    </div>
  );
}
