import { useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/layout/Sidebar";
import TopNav from "../components/layout/TopNav";
import { ErrorBanner } from "../components/ui/States";
import { useAppData } from "../context/AppDataContext";

export default function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { error, refresh } = useAppData();
  return (
    <div className="min-h-full">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="lg:pl-60">
        <TopNav onMenu={() => setMenuOpen(true)} />
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
          {error && <div className="mb-6"><ErrorBanner message={error} onRetry={refresh} /></div>}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
