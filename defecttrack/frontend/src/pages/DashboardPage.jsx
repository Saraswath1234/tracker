import { Bug } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ProjectFilter } from "../components/ui/Form";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { useAppData } from "../context/AppDataContext";
import { useAuth } from "../context/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { analyticsService } from "../services/dataService";
import { testCaseService } from "../services/testCaseService";
import { Link } from "react-router-dom";

const REFRESH_MS = 60_000;
const KPI_ORDER = ["CLOSED", "OPEN", "ACCEPTED", "READY_FOR_RETEST"];

/** Smoothly counts up/down whenever a KPI value changes (e.g. initial load, project switch, live refresh). */
function AnimatedNumber({ value, duration = 650 }) {
  const target = Number(value) || 0;
  const [display, setDisplay] = useState(0);
  const currentRef = useRef(0);

  useEffect(() => {
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }
    const from = currentRef.current;
    if (from === target) {
      setDisplay(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(from + (target - from) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        raf = requestAnimationFrame(step);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return <>{display}</>;
}

function ChartCard({ title, children, empty, className = "" }) {
  return (
    <section className={`rounded-xl border border-line bg-white p-6 shadow-sm ${className}`}>
      <h2 className="mb-4 text-base font-semibold text-ink">{title}</h2>
      {empty ? <p className="flex h-64 items-center justify-center text-sm text-muted">No defects to chart yet.</p> : <div className="h-64">{children}</div>}
    </section>
  );
}

function KpiCard({ to, label, count, color, suffix = "" }) {
  const content = (
    <>
      <span className="block text-sm font-medium text-muted">{label}</span>
      <p className="mt-2.5 text-3xl font-bold tracking-tight tabular-nums" style={{ color }}>
        {suffix ? `${Number(count).toFixed(2)}${suffix}` : <AnimatedNumber value={count} />}
      </p>
    </>
  );
  if (!to) {
    return (
      <div
        className="rounded-xl border border-line border-l-4 bg-white p-5 shadow-sm"
        style={{ borderLeftColor: color }}
      >
        {content}
      </div>
    );
  }
  return (
    <Link
      to={to}
      className="group rounded-xl border border-line border-l-4 bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow"
      style={{ borderLeftColor: color }}
    >
      {content}
    </Link>
  );
}

const tooltipStyle = {
  borderRadius: 8,
  border: "1px solid rgb(var(--color-line))",
  backgroundColor: "rgb(var(--color-surface))",
  color: "rgb(var(--color-ink))",
  fontSize: 12,
};
const tooltipItemStyle = { color: "rgb(var(--color-ink))" };
const axisTick = { fontSize: 12, fill: "rgb(var(--color-muted))" };

export default function DashboardPage() {
  const { user } = useAuth();
  const { projectId, selectedProject, statusByName } = useAppData();
  const isDeveloper = !user?.is_admin && user?.role?.code === "DEVELOPER";
  const tcLink = isDeveloper ? null : (pid_or_all => (pid_or_all ? `/test-cases?project_id=${pid_or_all}` : "/test-cases"));
  const pid = projectId === "all" ? null : projectId;
  const { data, loading, error, reload } = useAsync(() => analyticsService.dashboard(pid), [pid]);
  const { data: tcMetrics } = useAsync(() => testCaseService.getMetrics(pid), [pid]);

  // Keep the numbers current: refresh periodically and whenever the tab regains focus.
  useEffect(() => {
    const t = setInterval(() => reload({ quiet: true }), REFRESH_MS);
    const onFocus = () => reload({ quiet: true });
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [reload]);

  const header = (
    <div className="mb-5 flex justify-end">
      <h1 className="sr-only">Dashboard</h1>
      <ProjectFilter />
    </div>
  );
  if (loading && !data) return <>{header}<Spinner label="Counting defects" /></>;
  if (error && !data) return <>{header}<ErrorBanner message={error} onRetry={reload} /></>;

  const s = data.summary;
  const statusLink = (name) => `/defects?status_id=${statusByName[name]?.id ?? ""}`;
  const empty = s.total === 0;
  const orderedStatuses = [...data.statuses].sort((a, b) => {
    const ia = KPI_ORDER.indexOf(a.code);
    const ib = KPI_ORDER.indexOf(b.code);
    return (ia === -1 ? KPI_ORDER.length : ia) - (ib === -1 ? KPI_ORDER.length : ib);
  });
  const pieSlices = data.statuses.filter((st) => st.count > 0);
  const totalOverall = data.overall.total || 0;

  return (
    <>
      {header}
      {empty && (
        <div className="card mb-6">
          <EmptyState icon={Bug} title="No defects logged yet">
            Counts and charts fill in as soon as the first defect is logged{selectedProject ? " in this project" : ""}.
          </EmptyState>
        </div>
      )}

      <section aria-labelledby="tc-metrics-h" className="mb-6">
        <h2 id="tc-metrics-h" className="mb-3 text-sm font-semibold text-ink">Test Case Execution Metrics</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <KpiCard to={tcLink ? tcLink(pid) : null} label="Total Test Cases" count={tcMetrics?.total_test_cases ?? 0} color="#2C5BD6" />
          <KpiCard to={tcLink ? tcLink(pid) : null} label="Executed Test Cases" count={tcMetrics?.executed_test_cases ?? 0} color="#6366F1" />
          <KpiCard to={tcLink ? tcLink(pid) : null} label="Passed Test Cases" count={tcMetrics?.passed_test_cases ?? 0} color="#16A34A" />
          <KpiCard to={tcLink ? tcLink(pid) : null} label="Failed Test Cases" count={tcMetrics?.failed_test_cases ?? 0} color="#DC2626" />
          <KpiCard to={tcLink ? tcLink(pid) : null} label="EDR" count={tcMetrics?.edr ?? 0} suffix="%" color="#EA580C" />
          <KpiCard
            to={tcLink ? tcLink(pid) : null}
            label="FTPR (First Time Pass)"
            count={tcMetrics?.ftpr ?? 0}
            suffix="%"
            color="#0D9488"
          />
        </div>
      </section>

      {/* A. Defect summary KPI cards: light tinted boxes with vertical accent bar & bold animated numbers */}
      <section aria-labelledby="summary-h" className="mb-6">
        <h2 id="summary-h" className="sr-only">Defect summary</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <KpiCard to="/defects" label="Total defects" count={s.total} color="#2C5BD6" />
          {orderedStatuses.map((st) => (
            <KpiCard
              key={st.code}
              to={statusLink(st.name)}
              label={st.name}
              count={st.count}
              color={st.color}
            />
          ))}
        </div>
      </section>

      {/* B. Defect analytics */}
      <section aria-labelledby="analytics-h">
        <h2 id="analytics-h" className="sr-only">Defect analytics</h2>
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Overall defect summary: static donut chart (~80% of card) + color legend without redundant counts */}
          <section className="rounded-xl border border-line bg-white p-6 shadow-sm" aria-labelledby="overall-h">
            <h2 id="overall-h" className="mb-3 text-base font-semibold text-ink">Overall defect summary</h2>
            {empty ? <p className="flex h-64 items-center justify-center text-sm text-muted">No defects to summarise yet.</p> : (
              <div className="flex h-64 flex-col">
                <div className="relative min-h-0 flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        isAnimationActive={false}
                        data={pieSlices}
                        dataKey="count"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="56%"
                        outerRadius="86%"
                        startAngle={90}
                        endAngle={-270}
                        paddingAngle={pieSlices.length > 1 ? 3 : 0}
                        cornerRadius={pieSlices.length > 1 ? 4 : 0}
                        stroke="none"
                      >
                        {pieSlices.map((st) => <Cell key={st.name} fill={st.color} />)}
                      </Pie>
                      <Tooltip
                        wrapperStyle={{ zIndex: 20 }}
                        contentStyle={tooltipStyle}
                        itemStyle={tooltipItemStyle}
                        formatter={(val, name) => {
                          const pct = totalOverall ? Math.round((Number(val) / totalOverall) * 100) : 0;
                          return [`${val} (${pct}%)`, name];
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-3xl font-bold tabular-nums text-ink">{totalOverall}</span>
                    <span className="mt-0.5 text-xs font-medium text-muted">Total defects</span>
                  </div>
                </div>

                <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 pt-2 text-xs font-medium text-muted">
                  {data.statuses.map((st) => (
                    <li key={st.name}>
                      <Link to={statusLink(st.name)} className="inline-flex items-center gap-1.5 hover:text-brand-600">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: st.color }} />
                        <span>{st.name}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <ChartCard title="Open defects by priority" empty={empty}>
            <ResponsiveContainer>
              <BarChart data={data.priorities} margin={{ top: 16, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="rgb(var(--color-line))" />
                <XAxis dataKey="name" tick={axisTick} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: "rgb(var(--color-canvas))" }} contentStyle={tooltipStyle} itemStyle={tooltipItemStyle} />
                <Bar isAnimationActive={false} dataKey="open_count" name="Open defects" radius={[4, 4, 0, 0]} maxBarSize={64}
                  label={{ position: "top", fontSize: 12, fill: "rgb(var(--color-ink))" }}>
                  {data.priorities.map((p) => <Cell key={p.name} fill={p.color} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Defects by project" empty={empty} className="lg:col-span-2">
            <ResponsiveContainer>
              <BarChart data={data.projects} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid horizontal={false} stroke="rgb(var(--color-line))" />
                <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" tick={axisTick} width={150} tickLine={false} axisLine={false}
                  tickFormatter={(v) => (v.length > 20 ? `${v.slice(0, 19)}…` : v)} />
                <Tooltip cursor={{ fill: "rgb(var(--color-canvas))" }} contentStyle={tooltipStyle} itemStyle={tooltipItemStyle} />
                <Bar isAnimationActive={false} dataKey="count" name="Defects" fill="#2C5BD6" radius={[0, 4, 4, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>
    </>
  );
}
