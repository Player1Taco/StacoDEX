import { Routes, Route } from "react-router-dom";
import { Layout } from "@/components/Layout";
import Home from "@/pages/Home";
import Pool from "@/pages/Pool";
import Tokens from "@/pages/Tokens";
import TokenDetail from "@/pages/TokenDetail";
import Leaderboard from "@/pages/Leaderboard";
import Agents from "@/pages/Agents";

export function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/pool" element={<Pool />} />
        <Route path="/tokens" element={<Tokens />} />
        <Route path="/tokens/:address" element={<TokenDetail />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/agents" element={<Agents />} />
      </Routes>
    </Layout>
  );
}
