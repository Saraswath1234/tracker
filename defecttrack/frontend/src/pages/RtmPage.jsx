import { AlertTriangle, Bug, CheckCircle2, Clock, FileUp, GitCompareArrows, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import { ProjectFilter, Tabs } from "../components/ui/Form";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { TableShell, Th, rowClass, theadClass } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { downloadFile } from "../services/api";
import { testCaseService } from "../services/testCaseService";

function ReadinessBadge({ status }) {
  const styles = {
    Ready: "bg-success-50 text-success-700 border-success-200",
    Verified: "bg-success-50 text-success-700 border-success-200",
    Impacted: "bg-danger-50 text-danger-700 border-danger-200",
    "In Progress": "bg-warning-50 text-warning-700 border-warning-200",
    Pending: "bg-canvas text-muted border-line",
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status] || styles.Pending}`}>
      {status}
    </span>
  );
}

function ExecBadge({ status }) {
  const styles = {
    Pass: "bg-success-50 text-success-700",
    Fail: "bg-danger-50 text-danger-700",
    "Not Run": "bg-canvas text-muted",
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status] || styles["Not Run"]}`}>
      {status}
    </span>
  );
}

export default function RtmPage() {
  const { projectId, selectedProject } = useAppData();
  const toast = useToast();
  const pid = projectId === "all" ? null : Number(projectId);
  const { data, loading, error, reload } = useAsync(() => testCaseService.getRtm(pid), [pid]);

  const [tab, setTab] = useState("summary");
  const [search, setSearch] = useState("");
  const [reqFilter, setReqFilter] = useState("");
  const [readinessFilter, setReadinessFilter] = useState("");
  const [exporting, setExporting] = useState(false);

  const summary = data?.summary || {};
  const requirements = data?.requirements || [];
  const rows = data?.rows || [];

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (reqFilter && r.requirement !== reqFilter) return false;
      if (readinessFilter && r.readiness !== readinessFilter) return false;
      if (!q) return true;
      return [
        r.requirement,
        r.sub_feature,
        r.test_case_id,
        r.scenario,
        r.linked_defect?.defect_code,
        r.linked_defect?.status_name,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, search, reqFilter, readinessFilter]);

  const exportExcel = async () => {
    setExporting(true);
    try {
      const path = pid ? `/api/test-cases/rtm/export?project_id=${pid}` : "/api/test-cases/rtm/export";
      const file = selectedProject ? `${selectedProject.code.toLowerCase()}-rtm.xlsx` : "rtm-traceability-matrix.xlsx";
      await downloadFile(path, file);
      toast.success("RTM Excel exported.");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setExporting(false);
    }
  };

  const openRequirement = (reqName) => {
    setReqFilter(reqName);
    setTab("matrix");
  };

  return (
    <>
      <PageHeader
        title="Requirement Traceability Matrix (RTM)"
        description="Live end-to-end traceability across Requirements, Test Cases, Execution Results, and Linked Defects."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <ProjectFilter />
            <Button variant="secondary" icon={FileUp} loading={exporting} onClick={exportExcel} disabled={!rows.length}>
              Export RTM
            </Button>
          </div>
        }
      />

      <ErrorBanner message={error} onRetry={reload} />

      {loading && !data ? (
        <Spinner label="Building RTM" />
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={GitCompareArrows} title="No traceability data yet">
            Import Test Cases for {selectedProject ? selectedProject.name : "a project"} to generate the Requirement Traceability Matrix automatically.
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">Requirements</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-ink">{summary.total_requirements}</p>
              <p className="mt-1 text-xs text-muted">
                <span className="font-medium text-success-600">{summary.ready_requirements} Ready</span>
                {" · "}
                <span className="font-medium text-danger-600">{summary.impacted_requirements} Impacted</span>
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">Test Coverage</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-ink">{summary.coverage_pct}%</p>
              <p className="mt-1 text-xs text-muted">
                {summary.executed_cases} of {summary.total_cases} test cases executed
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">Pass Rate</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-success-600">{summary.pass_pct}%</p>
              <p className="mt-1 text-xs text-muted">
                <span className="text-success-600">{summary.passed} Pass</span>
                {" · "}
                <span className="text-danger-600">{summary.failed} Fail</span>
                {" · "}
                <span>{summary.not_run} Not Run</span>
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">Open Linked Defects</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-danger-600">{summary.open_defects}</p>
              <p className="mt-1 text-xs text-muted">Active defects blocking requirement sign-off</p>
            </div>
          </div>

          <Tabs
            tabs={[
              { id: "summary", label: `Requirement Summary (${requirements.length})` },
              { id: "matrix", label: `Traceability Matrix (${rows.length})` },
            ]}
            active={tab}
            onChange={setTab}
          />

          {tab === "summary" ? (
            <div className="card overflow-hidden">
              <TableShell>
                <thead className={theadClass}>
                  <tr>
                    <Th>Requirement</Th>
                    <Th className="text-center">Test Cases</Th>
                    <Th className="text-center">Passed</Th>
                    <Th className="text-center">Failed</Th>
                    <Th className="text-center">Not Run</Th>
                    <Th className="text-center">Open Defects</Th>
                    <Th className="min-w-[160px]">Coverage</Th>
                    <Th className="text-center">Readiness</Th>
                  </tr>
                </thead>
                <tbody>
                  {requirements.map((req) => (
                    <tr
                      key={req.requirement}
                      onClick={() => openRequirement(req.requirement)}
                      className={`${rowClass} cursor-pointer`}
                      title="Click to inspect test cases & defects for this requirement"
                    >
                      <td className="px-4 py-3.5 font-medium text-brand-600 hover:underline">{req.requirement}</td>
                      <td className="px-4 py-3.5 text-center tabular-nums">{req.total_cases}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums text-success-600">{req.passed}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums text-danger-600">{req.failed}</td>
                      <td className="px-4 py-3.5 text-center tabular-nums text-muted">{req.not_run}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums">
                        {req.open_defects > 0 ? (
                          <span className="inline-flex items-center gap-1 text-danger-600">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {req.open_defects}
                          </span>
                        ) : (
                          <span className="text-muted">0</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-canvas">
                            <div className="h-full rounded-full bg-brand-600" style={{ width: `${req.coverage_pct}%` }} />
                          </div>
                          <span className="w-10 text-right text-xs font-medium tabular-nums text-muted">{req.coverage_pct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <ReadinessBadge status={req.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    className="input pl-9"
                    placeholder="Search requirement, sub feature, test case ID, scenario, or defect ID…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select className="input sm:w-56" value={reqFilter} onChange={(e) => setReqFilter(e.target.value)} aria-label="Filter by requirement">
                  <option value="">All requirements</option>
                  {requirements.map((r) => (
                    <option key={r.requirement} value={r.requirement}>{r.requirement}</option>
                  ))}
                </select>
                <select className="input sm:w-44" value={readinessFilter} onChange={(e) => setReadinessFilter(e.target.value)} aria-label="Filter by readiness">
                  <option value="">All statuses</option>
                  <option value="Verified">Verified</option>
                  <option value="Impacted">Impacted</option>
                  <option value="Pending">Pending</option>
                </select>
              </div>

              <div className="card overflow-hidden">
                {filteredRows.length === 0 ? (
                  <EmptyState icon={Clock} title="No matching rows">Try clearing your search or filters.</EmptyState>
                ) : (
                  <TableShell>
                    <thead className={theadClass}>
                      <tr>
                        <Th>Requirement</Th>
                        <Th>Sub Features</Th>
                        <Th>Test Case ID</Th>
                        <Th className="min-w-[280px]">Test Scenario</Th>
                        <Th className="text-center">Execution</Th>
                        <Th>Linked Defect</Th>
                        <Th>Defect Status</Th>
                        <Th className="text-center">Readiness</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((row) => (
                        <tr key={row.id} className={rowClass}>
                          <td className="whitespace-nowrap px-4 py-3.5 font-medium text-ink">{row.requirement}</td>
                          <td className="px-4 py-3.5 text-ink/90">{row.sub_feature || <span className="text-muted">—</span>}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-ink">{row.test_case_id}</td>
                          <td className="max-w-[380px] px-4 py-3.5 text-ink/90">
                            <span className="line-clamp-2" title={row.scenario}>{row.scenario || "—"}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center">
                            <ExecBadge status={row.execution_status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            {row.linked_defect ? (
                              <Link
                                to={`/defects/${row.linked_defect.id}`}
                                className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
                              >
                                <Bug className="h-3.5 w-3.5" />
                                {row.linked_defect.defect_code}
                              </Link>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            {row.linked_defect ? (
                              <StatusBadge name={row.linked_defect.status_name} />
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center">
                            <ReadinessBadge status={row.readiness} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </TableShell>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
