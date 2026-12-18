import { AlertTriangle, Bug, Clock, FileUp, GitCompareArrows, Search } from "lucide-react";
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

const STANDARD_RELEASES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ReadinessBadge({ status }) {
  const styles = {
    Ready: "bg-success-50 text-success-700 border-success-200",
    Verified: "bg-success-50 text-success-700 border-success-200",
    Impacted: "bg-danger-50 text-danger-700 border-danger-200",
    Deferred: "bg-slate-100 text-slate-700 border-slate-300",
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
  const [releaseFilter, setReleaseFilter] = useState("");
  const { data, loading, error, reload } = useAsync(
    () => testCaseService.getRtm(pid, releaseFilter || null),
    [pid, releaseFilter]
  );

  const [tab, setTab] = useState("summary");
  const [search, setSearch] = useState("");
  const [reqSearch, setReqSearch] = useState("");
  const [reqFilter, setReqFilter] = useState("");
  const [readinessFilter, setReadinessFilter] = useState("");
  const [execFilter, setExecFilter] = useState("");
  const [reqReadinessFilter, setReqReadinessFilter] = useState("");
  const [exporting, setExporting] = useState(false);
  const [savingKey, setSavingKey] = useState(null);

  const summary = data?.summary || {};
  const releaseProgress = data?.release_progress || [];
  const requirements = data?.requirements || [];
  const rows = data?.rows || [];
  const releaseOptions = useMemo(() => {
    const merged = new Set([...(data?.releases || []), ...STANDARD_RELEASES]);
    return [...merged];
  }, [data?.releases]);

  const matchesExec = (status) => {
    if (!execFilter) return true;
    const s = String(status || "Not Run");
    if (execFilter === "executed") return s !== "Not Run";
    if (execFilter === "not_run") return s === "Not Run";
    if (execFilter === "pass") return s === "Pass";
    if (execFilter === "fail") return s === "Fail";
    return true;
  };

  const filteredRequirements = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return requirements.filter((req) => {
      if (reqReadinessFilter && req.status !== reqReadinessFilter) return false;
      const notRun = Math.max(0, (req.total_cases || 0) - (req.passed || 0) - (req.failed || 0));
      const executed = (req.passed || 0) + (req.failed || 0);
      if (execFilter === "executed" && executed === 0) return false;
      if (execFilter === "not_run" && notRun === 0) return false;
      if (execFilter === "pass" && (req.passed || 0) === 0) return false;
      if (execFilter === "fail" && (req.failed || 0) === 0) return false;
      if (!q) return true;
      return `${req.req_id} ${req.requirement}`.toLowerCase().includes(q);
    });
  }, [requirements, reqSearch, reqReadinessFilter, execFilter]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (reqFilter && r.requirement !== reqFilter) return false;
      if (readinessFilter && r.readiness !== readinessFilter) return false;
      if (!matchesExec(r.execution_status)) return false;
      if (!q) return true;
      return [
        r.req_id,
        r.requirement,
        r.sub_feature,
        r.test_case_id,
        r.scenario,
        r.release,
        r.linked_defect?.defect_code,
        r.linked_defect?.status_name,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, reqFilter, readinessFilter, execFilter]);

  const exportExcel = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (pid) params.set("project_id", String(pid));
      if (releaseFilter) params.set("release", releaseFilter);
      const q = params.toString();
      const path = q ? `/api/test-cases/rtm/export?${q}` : "/api/test-cases/rtm/export";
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

  const assignRelease = async ({ requirement, rowId, release, applyAll = false }) => {
    const key = applyAll ? "all" : rowId ? `row-${rowId}` : `req-${requirement}`;
    setSavingKey(key);
    try {
      const res = await testCaseService.setRtmRelease({
        project_id: pid,
        requirement: requirement ?? null,
        row_id: rowId ?? null,
        release,
        apply_all: applyAll,
      });
      await reload({ quiet: true });
      if (applyAll) {
        toast.success(release ? `Release set to ${release} for all ${res.updated} test cases.` : `Release cleared for all ${res.updated} test cases.`);
      } else {
        toast.success(release ? `Release set to ${release}.` : "Release cleared.");
      }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Requirement Traceability Matrix (RTM)"
        description="Release-wise traceability across ReqID, Test ID, Defect ID, and Defect Status (Open / Closed / Deferred)."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <ProjectFilter />
            <select
              className="input w-36 py-2 text-sm"
              value={releaseFilter}
              onChange={(e) => setReleaseFilter(e.target.value)}
              aria-label="Filter by Release"
            >
              <option value="">All Releases</option>
              {releaseOptions.map((rel) => (
                <option key={rel} value={rel}>{rel}</option>
              ))}
            </select>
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
          <EmptyState icon={GitCompareArrows} title={releaseFilter ? `No RTM entries for ${releaseFilter}` : "No traceability data yet"}>
            {releaseFilter
              ? "Try choosing 'All Releases' or assign defects/test cases to this release."
              : `Import Test Cases for ${selectedProject ? selectedProject.name : "a project"} to generate the Requirement Traceability Matrix automatically.`}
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
              <p className="text-xs font-medium uppercase tracking-wider text-muted">Linked Defects</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-danger-600">{summary.open_defects}</p>
              <p className="mt-1 text-xs text-muted">
                Open · <span className="font-medium text-ink">{summary.deferred_defects || 0} Deferred</span>
              </p>
            </div>
          </div>

          <Tabs
            tabs={[
              { id: "summary", label: `Requirement Summary (${filteredRequirements.length})` },
              { id: "matrix", label: `Traceability Matrix (${filteredRows.length})` },
              { id: "releases", label: `Release Progress (${releaseProgress.length})` },
            ]}
            active={tab}
            onChange={setTab}
          />

          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-muted">Execution Filter:</span>
            {[
              { id: "", label: `All (${summary.total_cases ?? rows.length})` },
              { id: "executed", label: `Executed (${summary.executed_cases ?? 0})` },
              { id: "not_run", label: `Not Run (${summary.not_run ?? 0})` },
              { id: "pass", label: `Pass (${summary.passed ?? 0})` },
              { id: "fail", label: `Fail (${summary.failed ?? 0})` },
            ].map((opt) => (
              <button
                key={opt.id || "all"}
                type="button"
                onClick={() => setExecFilter(opt.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  execFilter === opt.id
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-line bg-white text-ink hover:bg-canvas"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {tab === "summary" ? (
            <div className="space-y-4">
              <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    className="input pl-9"
                    placeholder="Search Req ID or requirement…"
                    value={reqSearch}
                    onChange={(e) => setReqSearch(e.target.value)}
                  />
                </div>
                <select
                  className="input sm:w-44"
                  value={reqReadinessFilter}
                  onChange={(e) => setReqReadinessFilter(e.target.value)}
                  aria-label="Filter requirements by readiness"
                >
                  <option value="">All readiness</option>
                  <option value="Ready">Ready</option>
                  <option value="Impacted">Impacted</option>
                  <option value="In Progress">In Progress</option>
                </select>
              </div>
              <div className="card overflow-hidden">
                <TableShell>
                  <thead className={theadClass}>
                    <tr>
                      <Th>Req ID</Th>
                      <Th>Requirement</Th>
                      <Th>Release</Th>
                      <Th className="text-center">Test Cases</Th>
                      <Th className="text-center">Passed</Th>
                      <Th className="text-center">Failed</Th>
                      <Th className="text-center">Not Run</Th>
                      <Th className="text-center">Open Defects</Th>
                      <Th className="text-center">Deferred</Th>
                      <Th className="min-w-[160px]">Coverage</Th>
                      <Th className="text-center">Readiness</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRequirements.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-4 py-8 text-center text-sm text-muted">
                          No requirements match the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredRequirements.map((req) => {
                        const notRunCount = Math.max(0, (req.total_cases || 0) - (req.passed || 0) - (req.failed || 0));
                        return (
                          <tr
                            key={req.requirement}
                            onClick={() => openRequirement(req.requirement)}
                            className={`${rowClass} cursor-pointer`}
                            title="Click to inspect test cases & defects for this requirement"
                          >
                            <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-ink">{req.req_id}</td>
                            <td className="px-4 py-3.5 font-medium text-brand-600 hover:underline">{req.requirement}</td>
                            <td className="whitespace-nowrap px-4 py-3.5 text-xs" onClick={(e) => e.stopPropagation()}>
                              <select
                                className="input w-28 py-1 text-xs"
                                value={(req.releases || []).length === 1 ? req.releases[0] : ""}
                                disabled={savingKey === "all" || savingKey === `req-${req.requirement}`}
                                onChange={(e) => assignRelease({ release: e.target.value, applyAll: true })}
                                aria-label={`Release for ${req.requirement}`}
                                title="Selecting a release assigns it to all rows"
                              >
                                <option value="">{(req.releases || []).length > 1 ? req.releases.join(", ") : "Select…"}</option>
                                {releaseOptions.map((rel) => (
                                  <option key={rel} value={rel}>{rel}</option>
                                ))}
                              </select>
                            </td>
                            <td className="px-4 py-3.5 text-center tabular-nums">{req.total_cases}</td>
                            <td className="px-4 py-3.5 text-center font-medium tabular-nums text-success-600">{req.passed}</td>
                            <td className="px-4 py-3.5 text-center font-medium tabular-nums text-danger-600">{req.failed}</td>
                            <td className="px-4 py-3.5 text-center font-medium tabular-nums text-muted">{notRunCount}</td>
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
                            <td className="px-4 py-3.5 text-center font-medium tabular-nums text-muted">
                              {req.deferred_defects || 0}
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
                        );
                      })
                    )}
                  </tbody>
                </TableShell>
              </div>
            </div>
          ) : tab === "releases" ? (
            <div className="card overflow-hidden">
              <TableShell>
                <thead className={theadClass}>
                  <tr>
                    <Th>Release</Th>
                    <Th className="text-center">Test Cases</Th>
                    <Th className="text-center">Executed</Th>
                    <Th className="text-center">Passed</Th>
                    <Th className="text-center">Failed</Th>
                    <Th className="text-center">Not Run</Th>
                    <Th className="text-center">Open Defects</Th>
                    <Th className="text-center">Closed Defects</Th>
                    <Th className="text-center">Deferred</Th>
                    <Th className="min-w-[160px]">Coverage</Th>
                    <Th className="text-center">Pass Rate</Th>
                  </tr>
                </thead>
                <tbody>
                  {releaseProgress.map((rp) => (
                    <tr
                      key={rp.release}
                      onClick={() => {
                        if (rp.release !== "Unassigned") setReleaseFilter(rp.release);
                        setTab("summary");
                      }}
                      className={`${rowClass} cursor-pointer`}
                      title="Click to view requirements and defects for this release"
                    >
                      <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-brand-600">{rp.release}</td>
                      <td className="px-4 py-3.5 text-center tabular-nums">{rp.total_cases}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums">{rp.executed_cases}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums text-success-600">{rp.passed}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums text-danger-600">{rp.failed}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums text-muted">{rp.not_run}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums">
                        {rp.open_defects > 0 ? (
                          <span className="inline-flex items-center gap-1 text-danger-600">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {rp.open_defects}
                          </span>
                        ) : (
                          <span className="text-muted">0</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums text-success-600">{rp.closed_defects}</td>
                      <td className="px-4 py-3.5 text-center font-medium tabular-nums text-muted">{rp.deferred_defects}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-canvas">
                            <div className="h-full rounded-full bg-brand-600" style={{ width: `${rp.coverage_pct}%` }} />
                          </div>
                          <span className="w-10 text-right text-xs font-medium tabular-nums text-muted">{rp.coverage_pct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center font-semibold tabular-nums text-success-600">{rp.pass_pct}%</td>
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
                    placeholder="Search ReqID, requirement, test ID, scenario, release, or defect ID…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select className="input sm:w-56" value={reqFilter} onChange={(e) => setReqFilter(e.target.value)} aria-label="Filter by requirement">
                  <option value="">All requirements</option>
                  {requirements.map((r) => (
                    <option key={r.requirement} value={r.requirement}>{r.req_id} · {r.requirement}</option>
                  ))}
                </select>
                <select className="input sm:w-44" value={readinessFilter} onChange={(e) => setReadinessFilter(e.target.value)} aria-label="Filter by readiness">
                  <option value="">All statuses</option>
                  <option value="Verified">Verified</option>
                  <option value="Impacted">Impacted</option>
                  <option value="Deferred">Deferred</option>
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
                        <Th>Req ID</Th>
                        <Th>Requirement</Th>
                        <Th>Test ID</Th>
                        <Th className="min-w-[260px]">Test Scenario</Th>
                        <Th className="text-center">Execution</Th>
                        <Th>Defect ID</Th>
                        <Th>Defect Status</Th>
                        <Th>Release</Th>
                        <Th className="text-center">Readiness</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((row) => (
                        <tr key={row.id} className={rowClass}>
                          <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-ink">{row.req_id}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 font-medium text-ink">{row.requirement}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-ink">{row.test_case_id}</td>
                          <td className="max-w-[360px] px-4 py-3.5 text-ink/90">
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
                          <td className="whitespace-nowrap px-4 py-3.5 text-xs">
                            <select
                              className="input w-24 py-1 text-xs"
                              value={row.release || ""}
                              disabled={savingKey === `row-${row.id}`}
                              onChange={(e) => assignRelease({ rowId: row.id, release: e.target.value })}
                              aria-label={`Release for ${row.test_case_id}`}
                            >
                              <option value="">Select…</option>
                              {releaseOptions.map((rel) => (
                                <option key={rel} value={rel}>{rel}</option>
                              ))}
                            </select>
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
