import { Bug, FolderCheck, RotateCcw, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Button from "../components/ui/Button";
import { Tabs } from "../components/ui/Form";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { defectService } from "../services/dataService";
import { testCaseService } from "../services/testCaseService";
import { fmtDateTime } from "../utils/format";

function daysRemaining(deletedAt) {
  if (!deletedAt) return 30;
  const elapsedMs = Date.now() - new Date(deletedAt).getTime();
  const elapsedDays = Math.floor(elapsedMs / 86400000);
  return Math.max(0, 30 - elapsedDays);
}

export default function RecycleBinPage() {
  const { user, hasPermission } = useAuth();
  const toast = useToast();
  const canDefects = hasPermission("records.delete");
  const canTestCases = user?.is_admin || ["ADMIN", "TEST_LEAD", "TESTER"].includes(user?.role?.code);

  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [defects, setDefects] = useState([]);
  const [testCases, setTestCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [restoringKey, setRestoringKey] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dList, tcList] = await Promise.all([
        canDefects ? defectService.deleted() : Promise.resolve([]),
        canTestCases ? testCaseService.listDeletedRows() : Promise.resolve([]),
      ]);
      setDefects(Array.isArray(dList) ? dList : []);
      setTestCases(Array.isArray(tcList) ? tcList : []);
    } catch (err) {
      setError(err.message || "Failed to load recycle bin.");
    } finally {
      setLoading(false);
    }
  }, [canDefects, canTestCases]);

  useEffect(() => {
    load();
  }, [load]);

  const items = useMemo(() => {
    const mappedDefects = defects.map((d) => ({
      key: `defect-${d.id}`,
      type: "defect",
      id: d.id,
      code: d.defect_code,
      title: d.summary,
      location: d.project ? `${d.project.name} (${d.project.code})` : "—",
      deletedAt: d.deleted_at,
      deletedBy: d.deleted_by?.full_name || "—",
    }));
    const mappedCases = testCases.map((tc) => ({
      key: `tc-${tc.id}`,
      type: "testcase",
      id: tc.id,
      code: tc.test_case_id,
      title: tc.summary || "Test case row",
      location: `${tc.project_name} · ${tc.sheet_name}`,
      deletedAt: tc.deleted_at,
      deletedBy: tc.deleted_by?.full_name || "—",
    }));

    const combined =
      tab === "defects"
        ? mappedDefects
        : tab === "testcases"
          ? mappedCases
          : [...mappedDefects, ...mappedCases];

    combined.sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));

    const q = search.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter((item) =>
      `${item.code} ${item.title} ${item.location} ${item.deletedBy}`.toLowerCase().includes(q),
    );
  }, [defects, testCases, tab, search]);

  const handleRestore = async (item) => {
    setRestoringKey(item.key);
    try {
      if (item.type === "defect") {
        await defectService.restore(item.id);
        toast.success(`${item.code} restored to Defect Management.`);
      } else {
        await testCaseService.restoreRow(item.id);
        toast.success(`${item.code} restored to Test Cases.`);
      }
      window.dispatchEvent(new Event("defecttrack:changed"));
      await load();
    } catch (err) {
      toast.error(err.message || "Failed to restore item.");
    } finally {
      setRestoringKey("");
    }
  };

  const tabs = [
    { id: "all", label: `All (${defects.length + testCases.length})` },
    ...(canDefects ? [{ id: "defects", label: `Defects (${defects.length})` }] : []),
    ...(canTestCases ? [{ id: "testcases", label: `Test Cases (${testCases.length})` }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Recycle Bin"
        description="Deleted defects and test cases from the last 30 days. Restore items back to their project or test sheet."
      />

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      <div className="card mb-4 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="input pl-9"
            placeholder="Search deleted items by ID, summary, project, or sheet…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search recycle bin"
          />
        </div>
      </div>

      <ErrorBanner message={error} onRetry={load} />

      <div className="card overflow-hidden">
        {loading ? (
          <Spinner label="Loading recycle bin" />
        ) : items.length === 0 ? (
          <EmptyState icon={Trash2} title="Recycle Bin is empty">
            {search
              ? "No deleted items match your search."
              : "Deleted defects and test cases from the last 30 days will appear here."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-canvas/70 text-xs font-semibold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Summary / Scenario</th>
                  <th className="px-4 py-3">Project / Sheet</th>
                  <th className="px-4 py-3">Deleted</th>
                  <th className="px-4 py-3">Retention</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((item) => {
                  const daysLeft = daysRemaining(item.deletedAt);
                  return (
                    <tr key={item.key} className="hover:bg-canvas/40">
                      <td className="whitespace-nowrap px-4 py-3">
                        {item.type === "defect" ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-50 px-2.5 py-0.5 text-xs font-medium text-danger-700">
                            <Bug className="h-3 w-3" /> Defect
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700">
                            <FolderCheck className="h-3 w-3" /> Test Case
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">{item.code}</td>
                      <td className="max-w-md px-4 py-3 text-ink">
                        <p className="line-clamp-2">{item.title}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted">{item.location}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">
                        <div>{item.deletedAt ? fmtDateTime(item.deletedAt) : "—"}</div>
                        <div>by {item.deletedBy}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-xs font-medium text-muted">
                          {daysLeft} day{daysLeft === 1 ? "" : "s"} left
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Button
                          variant="secondary"
                          icon={RotateCcw}
                          loading={restoringKey === item.key}
                          onClick={() => handleRestore(item)}
                        >
                          Restore
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
