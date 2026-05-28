import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Dashboard from "@/pages/Dashboard";
import FlameGraphPage from "@/pages/FlameGraphPage";

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/flamegraph" element={<FlameGraphPage />} />
      </Routes>
    </Router>
  );
}
