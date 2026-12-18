import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Bug,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import Button from "../components/ui/Button";
import Modal, { ConfirmDialog } from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import { Spinner } from "../components/ui/States";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { projectService } from "../services/dataService";
import { testCaseService } from "../services/testCaseService";

const STATUS_BADGE = {
  Pass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  Fail: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
  "Not Run": "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
};

function getEffectiveStatus(row) {
  const data = row.data || {};
  let statusVal = "";
  let actualVal = "";
  for (const [k, v] of Object.entries(data)) {
    const key = k.trim().toLowerCase();
    if (key === "status" || key === "execution status") statusVal = String(v ?? "").trim().toLowerCase();
    if (key === "actual result" || key === "actual_result" || key === "result") actualVal = String(v ?? "").trim().toLowerCase();
  }
  if (statusVal === "pass" || statusVal === "passed") return "Pass";
  if (statusVal === "fail" || statusVal === "failed") return "Fail";
  if (statusVal === "hold" || statusVal === "on hold") return "Hold";
  if (statusVal === "need to clarify") return "Need to clarify";
  if (statusVal === "not run" || statusVal === "no run") return "No Run";
  if (statusVal === "executed") {
    if (actualVal === "pass" || actualVal === "passed") return "Pass";
    if (actualVal === "fail" || actualVal === "failed") return "Fail";
    if (actualVal === "hold" || actualVal === "on hold") return "Hold";
    if (actualVal === "need to clarify") return "Need to clarify";
  }
  const st = row.execution_status || "No Run";
  return st === "Not Run" ? "No Run" : st;
}

const TESTING_PHASES = ["In-Sprint", "End to End", "UAT", "Production"];
const RELEASE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const isTestingPhaseCol = (col) =>
  /^testing\s*phase$/i.test(String(col?.label || "").trim()) ||
  /^testing\s*phase$/i.test(String(col?.key || "").trim());
const isReleaseCol = (col) =>
  /^release(\s*month)?$/i.test(String(col?.label || "").trim()) ||
  /^release(\s*month)?$/i.test(String(col?.key || "").trim());

const displayColLabel = (col) => {
  const label = String(col?.label || "").trim();
  if (/^module$/i.test(label)) return "Requirement";
  if (/^feature\s*\/\s*components?$/i.test(label)) return "Sub Features";
  return label;
};

const orderColumns = (columns = []) => {
  const isExpected = (c) => /expected\s*result/i.test(`${c?.label || ""} ${c?.key || ""}`);
  const isActual = (c) => /actual\s*result/i.test(`${c?.label || ""} ${c?.key || ""}`);
  const expIdx = columns.findIndex(isExpected);
  const actIdx = columns.findIndex(isActual);
  let ordered = columns;
  if (expIdx !== -1 && actIdx !== -1 && actIdx !== expIdx + 1) {
    const actCol = columns[actIdx];
    const withoutAct = columns.filter((_, i) => i !== actIdx);
    const newExpIdx = withoutAct.findIndex(isExpected);
    ordered = [...withoutAct.slice(0, newExpIdx + 1), actCol, ...withoutAct.slice(newExpIdx + 1)];
  }
  if (!ordered.some(isTestingPhaseCol)) {
    ordered = [...ordered, { key: "Testing Phase", label: "Testing Phase", order: ordered.length }];
  }
  if (!ordered.some(isReleaseCol)) {
    ordered = [...ordered, { key: "Release", label: "Release", order: ordered.length }];
  }
  return ordered;
};

const colWidthClass = (col) => {
  const name = `${col?.label || ""} ${col?.key || ""}`.toLowerCase();
  if (/step|scenario|expected|actual|precondition|description|comment|note|remark/.test(name)) {
    return "min-w-[290px] max-w-[440px]";
  }
  if (/module|feature|component|summary|title|data|input/.test(name)) {
    return "min-w-[170px] max-w-[260px]";
  }
  if (/id$|status|priority|result|type|phase/.test(name)) {
    return "min-w-[140px] whitespace-nowrap";
  }
  return "min-w-[150px] max-w-[260px]";
};

const formatCellDisplay = (col, rawValue, rowIndex) => {
  const text = String(rawValue ?? "");
  if (!text.trim()) return text;
  const name = `${col?.label || ""} ${col?.key || ""}`.toLowerCase();
  if (!/step|procedure/.test(name)) return text;
  let stepNum = 0;
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      stepNum += 1;
      const clean = trimmed.replace(/^\d+(?:\.\d+)*[.)]\s*/, "");
      return `${rowIndex}.${stepNum} ${clean}`;
    })
    .filter(Boolean)
    .join("\n");
};

const nextTestCaseId = (columns = [], rows = [], sheetName = "") => {
  const tcCol = columns.find((c) => /test\s*case\s*id|^tc\s*id$/i.test(`${c?.label || ""} ${c?.key || ""}`));
  if (!tcCol) return null;
  let bestPrefix = null;
  let maxNum = 0;
  let pad = 2;
  for (const r of rows) {
    const val = String(r?.data?.[tcCol.key] ?? "").trim();
    const m = /^(.*?)(\d+)$/.exec(val);
    if (m) {
      const num = parseInt(m[2], 10);
      if (num >= maxNum) {
        maxNum = num;
        bestPrefix = m[1];
        pad = Math.max(pad, m[2].length);
      }
    }
  }
  if (bestPrefix === null) {
    const short = String(sheetName || "").split(/\s*[-–]\s*/)[0].trim();
    const prefix = short && short.length <= 6 ? `${short}-` : "TC-";
    return { key: tcCol.key, value: `${prefix}${String(1).padStart(pad, "0")}` };
  }
  return { key: tcCol.key, value: `${bestPrefix}${String(maxNum + 1).padStart(pad, "0")}` };
};

export default function TestCasesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlProjectId = searchParams.get("project_id");
  const { projects } = useAppData();
  const [fullProjects, setFullProjects] = useState([]);
  const toast = useToast();

  // Delete project test cases modal
  const [deleteProjectTarget, setDeleteProjectTarget] = useState(null);
  const [deletingProject, setDeletingProject] = useState(false);
  const [deletingRow, setDeletingRow] = useState(null);

  // Imported sheets & active tab
  const [sheets, setSheets] = useState([]);
  const [loadingSheets, setLoadingSheets] = useState(true);
  const [activeSheetId, setActiveSheetId] = useState(() => Number(searchParams.get("sheet_id")) || null);

  // Active sheet detail
  const [activeSheet, setActiveSheet] = useState(null);
  const [rows, setRows] = useState([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Import Excel panel
  const [showImport, setShowImport] = useState(false);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [selectedSheets, setSelectedSheets] = useState([]);
  const [activePreviewSheet, setActivePreviewSheet] = useState(null);
  const [projectId, setProjectId] = useState("");
  const [reimportMode, setReimportMode] = useState("new_version");
  const [importing, setImporting] = useState(false);

  // Inline row editing
  const [editingRowId, setEditingRowId] = useState(null);
  const [editData, setEditData] = useState({});
  const [savingRow, setSavingRow] = useState(false);

  // Add row
  const [addingRow, setAddingRow] = useState(false);
  const [newRowData, setNewRowData] = useState({});

  // Execution modal
  const [execRow, setExecRow] = useState(null);
  const [execStatus, setExecStatus] = useState("Not Run");
  const [actualResult, setActualResult] = useState("");
  const [comments, setComments] = useState("");
  const [fallbackProjectId, setFallbackProjectId] = useState("");
  const [savingExec, setSavingExec] = useState(false);

  const loadAllSheets = async (preferredId = null) => {
    if (!urlProjectId) {
      setLoadingSheets(false);
      return;
    }
    setLoadingSheets(true);
    try {
      const list = await testCaseService.listSheets(urlProjectId);
      setSheets(list);
      if (list.length > 0) {
        const targetId =
          preferredId && list.some((s) => s.id === preferredId)
            ? preferredId
            : activeSheetId && list.some((s) => s.id === activeSheetId)
              ? activeSheetId
              : list[0].id;
        setActiveSheetId(targetId);
      } else {
        setActiveSheetId(null);
        setActiveSheet(null);
        setRows([]);
      }
    } catch (err) {
      toast.error(err.message || "Failed to load test case sheets.");
    } finally {
      setLoadingSheets(false);
    }
  };

  useEffect(() => {
    setProjectId(urlProjectId || "");
    setShowImport(searchParams.get("import") === "1");
    if (!urlProjectId) {
      projectService.list().then(setFullProjects).catch(() => {});
    }
    loadAllSheets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlProjectId]);

  useEffect(() => {
    if (!activeSheetId) return;
    setEditingRowId(null);
    setAddingRow(false);
    setSearch("");
    setStatusFilter("ALL");
    let cancelled = false;
    setLoadingRows(true);
    testCaseService
      .getSheetDetail(activeSheetId)
      .then((res) => {
        if (cancelled) return;
        setActiveSheet(res.sheet);
        setRows(res.rows);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err.message || "Failed to load sheet data.");
      })
      .finally(() => {
        if (!cancelled) setLoadingRows(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheetId]);

  // Import handlers
  const handleFileChange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setLoadingPreview(true);
    setPreview(null);
    setSelectedSheets([]);
    setActivePreviewSheet(null);
    try {
      const data = await testCaseService.previewWorkbook(f);
      setPreview(data);
      if (data.sheets.length > 0) {
        setActivePreviewSheet(data.sheets[0].sheet_name);
        setSelectedSheets(data.sheets.map((s) => s.sheet_name));
      }
    } catch (err) {
      toast.error(err.message || "Failed to preview Excel workbook.");
    } finally {
      setLoadingPreview(false);
    }
  };

  const toggleSheet = (name) => {
    setSelectedSheets((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name],
    );
  };

  const handleImport = async () => {
    if (!file || selectedSheets.length === 0) {
      toast.error("Please select at least one sheet to import.");
      return;
    }
    setImporting(true);
    try {
      const imported = await testCaseService.importWorkbook({
        file,
        selectedSheets,
        projectId: projectId ? Number(projectId) : null,
        reimportMode,
      });
      toast.success(`Imported ${imported.length} sheet(s) successfully.`);
      setShowImport(false);
      setFile(null);
      setPreview(null);
      setSelectedSheets([]);
      await loadAllSheets(imported[0]?.id || null);
    } catch (err) {
      toast.error(err.message || "Import failed.");
    } finally {
      setImporting(false);
    }
  };

  // Row edit handlers
  const startEditRow = (row) => {
    setEditingRowId(row.id);
    setEditData({ ...(row.data || {}) });
  };

  const saveEditRow = async (rowId) => {
    setSavingRow(true);
    try {
      const updated = await testCaseService.updateRow(rowId, editData);
      setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditingRowId(null);
      setEditData({});
      toast.success("Row saved.");
    } catch (err) {
      toast.error(err.message || "Failed to save row.");
    } finally {
      setSavingRow(false);
    }
  };

  const startAddRow = () => {
    const empty = {};
    (activeSheet?.columns || []).forEach((c) => {
      empty[c.key] = "";
    });
    const autoId = nextTestCaseId(activeSheet?.columns, rows, activeSheet?.sheet_name);
    if (autoId) empty[autoId.key] = autoId.value;
    setNewRowData(empty);
    setAddingRow(true);
  };

  const saveNewRow = async () => {
    if (!activeSheet) return;
    setSavingRow(true);
    try {
      const created = await testCaseService.addRow(activeSheet.id, newRowData);
      setRows((prev) => [...prev, created]);
      setAddingRow(false);
      setNewRowData({});
      toast.success("Row added.");
    } catch (err) {
      toast.error(err.message || "Failed to add row.");
    } finally {
      setSavingRow(false);
    }
  };

  // Execution handlers
  const saveInlineSelect = async (row, colKey, label, value) => {
    const updatedData = { ...(row.data || {}), [colKey]: value };
    try {
      const updated = await testCaseService.updateRow(row.id, updatedData);
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
      toast.success(value ? `${label} set to ${value}.` : `${label} cleared.`);
    } catch (err) {
      toast.error(err.message || `Failed to update ${label}`);
    }
  };

  const openExecModal = (row) => {
    setExecRow(row);
    setExecStatus(getEffectiveStatus(row));
    const data = row.data || {};
    const actualKey = Object.keys(data).find((k) => ["actual result", "actual_result", "result"].includes(k.trim().toLowerCase()));
    const cellActual = actualKey ? String(data[actualKey] ?? "").trim() : "";
    setActualResult(row.actual_result || cellActual || "");
    setComments(row.comments || "");
    setFallbackProjectId(
      activeSheet?.project_id
        ? String(activeSheet.project_id)
        : projects[0]?.id
          ? String(projects[0].id)
          : "",
    );
  };

  const handleSaveExecution = async () => {
    if (!execRow) return;
    setSavingExec(true);
    try {
      const updated = await testCaseService.executeRow(execRow.id, {
        execution_status: execStatus,
        actual_result: actualResult || null,
        comments: comments || null,
        project_id: fallbackProjectId ? Number(fallbackProjectId) : null,
      });
      setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setExecRow(null);
      if (updated.linked_defect_code && !execRow.linked_defect_id) {
        toast.success(`Marked Fail — created linked defect ${updated.linked_defect_code}`);
      } else {
        toast.success("Execution updated.");
      }
      if (execStatus === "Fail" && updated.linked_defect_id) {
        navigate(`/defects/${updated.linked_defect_id}/edit`);
      }
    } catch (err) {
      toast.error(err.message || "Failed to update execution.");
    } finally {
      setSavingExec(false);
    }
  };

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (statusFilter !== "ALL" && getEffectiveStatus(r) !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        String(r.linked_defect_code || "").toLowerCase().includes(q) ||
        Object.values(r.data || {}).some((v) => String(v ?? "").toLowerCase().includes(q))
      );
    });
  }, [rows, search, statusFilter]);

  const currentSheetPreview = preview?.sheets.find((s) => s.sheet_name === activePreviewSheet);
  const passCount = rows.filter((r) => getEffectiveStatus(r) === "Pass").length;
  const failCount = rows.filter((r) => getEffectiveStatus(r) === "Fail").length;
  const notRunCount = rows.filter((r) => getEffectiveStatus(r) === "No Run").length;

  const currentProject = projects.find((p) => String(p.id) === String(urlProjectId));

  const handleDeleteProjectTestCases = async () => {
    if (!deleteProjectTarget) return;
    setDeletingProject(true);
    try {
      await testCaseService.deleteProjectTestCases(deleteProjectTarget.id);
      toast.success(`Cleared all test cases for ${deleteProjectTarget.name}.`);
      setDeleteProjectTarget(null);
      if (urlProjectId) {
        await loadAllSheets();
      }
    } catch (err) {
      toast.error(err.message || "Failed to delete project test cases.");
    } finally {
      setDeletingProject(false);
    }
  };

  if (!urlProjectId) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Test Cases"
          subtitle="Choose a project to open its Test Cases workspace, import Excel sheets, or clear imported test cases."
        />
        <div className="grid gap-4 md:grid-cols-2">
          {(fullProjects.length > 0 ? fullProjects : projects).map((p) => {
            const active = p.is_active ?? p.status === "Active";
            return (
            <div key={p.id} className="card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-semibold text-ink">{p.name}</h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      active
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-500/15 text-slate-600"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        active ? "bg-emerald-500" : "bg-slate-400"
                      }`}
                    />
                    {active ? "Active" : "Inactive"}
                  </span>
                </div>
                <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Project Description
                </div>
                <p className="mt-1 text-sm text-ink">{p.description || "No description."}</p>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                <Button onClick={() => setSearchParams({ project_id: String(p.id) })}>
                  Open Workspace <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setSearchParams({ project_id: String(p.id), import: "1" })}
                >
                  <Upload className="mr-1.5 h-4 w-4" />
                  Import Excel
                </Button>
              </div>
            </div>
          );})}
        </div>

        {deleteProjectTarget && (
          <Modal
            onClose={() => setDeleteProjectTarget(null)}
            title={`Delete Test Cases for ${deleteProjectTarget.name}?`}
          >
            <p className="text-sm text-muted">
              This will remove all imported test case sheets for{" "}
              <strong>{deleteProjectTarget.name}</strong>. The project itself and its defects will
              not be deleted.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteProjectTarget(null)}>
                Cancel
              </Button>
              <Button
                onClick={handleDeleteProjectTestCases}
                disabled={deletingProject}
                className="bg-rose-600 hover:bg-rose-700"
              >
                {deletingProject ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            <span>{currentProject ? `${currentProject.name} — Test Cases` : "Test Cases"}</span>
            {sheets.length > 0 && (
              <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-brand-700">
                Total: {sheets.reduce((acc, s) => acc + (s.row_count || 0), 0)}
              </span>
            )}
          </span>
        }
        subtitle="Import multi-sheet Excel workbooks, edit test cases inline, and execute with automatic defect linking."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setSearchParams({})}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              All Projects
            </Button>
            <Button
              onClick={() => setDeleteProjectTarget(currentProject || { id: Number(urlProjectId), name: "this project" })}
              className="bg-rose-600 hover:bg-rose-700"
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Delete
            </Button>
          </div>
        }
      />

      {/* Inline Import Excel Panel */}
      {showImport && (
        <div className="space-y-4 rounded-lg border border-line bg-surface p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-brand-500/60 bg-brand-500/5 px-5 py-3.5 hover:bg-brand-500/10">
              <Upload className="h-5 w-5 text-brand-600" />
              <div>
                <div className="text-sm font-medium text-ink">
                  {file ? file.name : "Choose an Excel workbook (.xlsx, .xlsm)"}
                </div>
                <div className="text-xs text-muted">
                  All sheets are read dynamically without fixed templates.
                </div>
              </div>
              <input
                type="file"
                accept=".xlsx,.xlsm"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            {loadingPreview && (
              <div className="text-sm font-medium text-brand-600">Reading worksheets...</div>
            )}
          </div>

          {preview && (
            <div className="grid gap-5 lg:grid-cols-3">
              {/* Left: Sheet Checkboxes */}
              <div className="rounded-lg border border-line p-4 lg:col-span-1">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-ink">
                    Worksheets ({preview.sheets.length})
                  </h3>
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedSheets(preview.sheets.map((s) => s.sheet_name))}
                      className="font-medium text-brand-600 hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-muted">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedSheets([])}
                      className="font-medium text-muted hover:text-ink hover:underline"
                    >
                      Deselect All
                    </button>
                  </div>
                </div>

                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {preview.sheets.map((sheet) => {
                    const checked = selectedSheets.includes(sheet.sheet_name);
                    const isActive = activePreviewSheet === sheet.sheet_name;
                    return (
                      <div
                        key={sheet.sheet_name}
                        onClick={() => setActivePreviewSheet(sheet.sheet_name)}
                        className={`flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 text-sm transition-colors ${
                          isActive
                            ? "border-brand-500 bg-brand-500/10"
                            : "border-line hover:bg-surface-alt"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSheet(sheet.sheet_name);
                            }}
                            className="text-brand-600"
                            aria-label={`Select ${sheet.sheet_name}`}
                          >
                            {checked ? (
                              <CheckSquare className="h-4 w-4" />
                            ) : (
                              <Square className="h-4 w-4 text-muted" />
                            )}
                          </button>
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-muted" />
                          <span className="truncate font-medium text-ink">{sheet.sheet_name}</span>
                        </div>
                        <span className="ml-2 shrink-0 text-xs text-muted">
                          {sheet.total_rows} rows
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 space-y-3 border-t border-line pt-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      Project
                    </label>
                    <div className="w-full rounded-md border border-line bg-surface-alt/50 px-3 py-1.5 text-sm font-medium text-ink">
                      {currentProject ? `${currentProject.code} — ${currentProject.name}` : "Current Project"}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      If Sheet Already Exists
                    </label>
                    <select
                      value={reimportMode}
                      onChange={(e) => setReimportMode(e.target.value)}
                      className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink"
                    >
                      <option value="new_version">Import as New Version</option>
                      <option value="update_existing">Update Existing Data</option>
                    </select>
                  </div>

                  <Button
                    onClick={handleImport}
                    disabled={importing || selectedSheets.length === 0}
                    className="w-full"
                  >
                    {importing
                      ? "Importing..."
                      : `Import Selected Sheets (${selectedSheets.length})`}
                  </Button>
                </div>
              </div>

              {/* Right: Sheet Preview */}
              <div className="rounded-lg border border-line p-4 lg:col-span-2">
                {currentSheetPreview ? (
                  <>
                    <div className="mb-2">
                      <h4 className="text-sm font-semibold text-ink">
                        Preview: {currentSheetPreview.sheet_name}
                      </h4>
                      <p className="text-xs text-muted">
                        Showing first {currentSheetPreview.preview_rows.length} of{" "}
                        {currentSheetPreview.total_rows} rows ({currentSheetPreview.columns.length}{" "}
                        columns)
                      </p>
                    </div>
                    {currentSheetPreview.columns.length === 0 ? (
                      <div className="rounded border border-dashed border-line p-6 text-center text-sm text-muted">
                        This worksheet is empty.
                      </div>
                    ) : (
                      <div className="max-h-80 overflow-auto rounded border border-line">
                        <table className="min-w-full divide-y divide-line text-left text-xs">
                          <thead className="bg-surface-alt">
                            <tr>
                              <th className="px-3 py-2 font-semibold text-muted">#</th>
                              {currentSheetPreview.columns.map((col) => (
                                <th
                                  key={col.key}
                                  className="whitespace-nowrap px-3 py-2 font-semibold text-ink"
                                >
                                  {col.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {currentSheetPreview.preview_rows.map((row, idx) => (
                              <tr key={idx}>
                                <td className="px-3 py-2 text-muted">{idx + 1}</td>
                                {currentSheetPreview.columns.map((col) => (
                                  <td
                                    key={col.key}
                                    className="max-w-xs truncate whitespace-pre-wrap px-3 py-2 text-ink"
                                    title={String(row[col.key] ?? "")}
                                  >
                                    {String(row[col.key] ?? "")}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="p-6 text-center text-sm text-muted">
                    Select a worksheet to preview its contents.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Horizontal Sheet Tabs */}
      {loadingSheets ? (
        <Spinner label="Loading test cases..." />
      ) : sheets.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-surface p-10 text-center">
          <FileSpreadsheet className="mx-auto mb-3 h-8 w-8 text-muted" />
          <p className="text-sm font-medium text-ink">No test case sheets imported yet</p>
          <p className="mt-1 text-xs text-muted">
            Click <strong>Import Excel</strong> above to upload a workbook and select sheets.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Tabs Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-line pb-2">
            {sheets.map((s) => {
              const isActive = s.id === activeSheetId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSheetId(s.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? "bg-brand-600 text-white"
                      : "border border-line bg-surface text-ink hover:bg-surface-alt"
                  }`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>
                    {s.sheet_name}
                    {s.version > 1 ? ` (v${s.version})` : ""}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Sheet Controls & Table */}
          {loadingRows ? (
            <Spinner label="Loading sheet data..." />
          ) : (
            activeSheet && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => { setStatusFilter("ALL"); setSearch(""); }}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold tabular-nums transition-all ${
                        statusFilter === "ALL" && !search.trim()
                          ? "border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-500/30"
                          : "border-brand-200 bg-brand-50/60 text-brand-700 hover:bg-brand-50"
                      }`}
                    >
                      {statusFilter !== "ALL" ? `${statusFilter}: ${filteredRows.length}` : search.trim() ? `Matching: ${filteredRows.length}` : `Total: ${rows.length}`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter((s) => (s === "Pass" ? "ALL" : "Pass"))}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 transition-all ${
                        statusFilter === "Pass"
                          ? "border-emerald-600 bg-emerald-500/20 text-emerald-800 ring-1 ring-emerald-500/40"
                          : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Pass: {passCount}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter((s) => (s === "Fail" ? "ALL" : "Fail"))}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 transition-all ${
                        statusFilter === "Fail"
                          ? "border-rose-600 bg-rose-500/20 text-rose-800 ring-1 ring-rose-500/40"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                      }`}
                    >
                      <XCircle className="h-3.5 w-3.5" /> Fail: {failCount}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter((s) => (s === "No Run" ? "ALL" : "No Run"))}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 transition-all ${
                        statusFilter === "No Run"
                          ? "border-slate-600 bg-slate-500/20 text-slate-800 ring-1 ring-slate-500/40"
                          : "border-slate-500/30 bg-slate-500/10 text-slate-700 hover:bg-slate-500/20 dark:text-slate-300"
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" /> No Run: {notRunCount}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search any column..."
                      className="w-72 sm:w-80 rounded-md border border-line bg-surface px-3.5 py-1.5 text-sm text-ink focus:border-brand-500 focus:outline-none"
                    />
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="Pass">Pass</option>
                      <option value="Fail">Fail</option>
                      <option value="No Run">No Run</option>
                      <option value="Hold">Hold</option>
                      <option value="Need to clarify">Need to clarify</option>
                    </select>
                    <Button variant="secondary" onClick={startAddRow} disabled={addingRow}>
                      <Plus className="mr-1 h-4 w-4" />
                      Add Row
                    </Button>
                  </div>
                </div>

                {/* Editable Table */}
                <div className="overflow-x-auto rounded-xl border border-line bg-white">
                  <table className="w-max min-w-full border-collapse text-left text-sm [&_th]:border-b [&_th]:border-r [&_th]:border-line [&_th:last-child]:border-r-0 [&_td]:border-b [&_td]:border-r [&_td]:border-line [&_td:last-child]:border-r-0">
                    <thead className="bg-canvas text-xs font-bold tracking-wide text-ink">
                      <tr>
                        <th className="whitespace-nowrap px-4 py-3.5 font-bold text-ink">
                          #
                        </th>
                        <th className="whitespace-nowrap px-4 py-3.5 font-bold text-ink">
                          Linked Defect
                        </th>
                        {orderColumns(activeSheet.columns).map((col) => (
                          <th
                            key={col.key}
                            className={`whitespace-nowrap px-4 py-3.5 font-bold text-ink ${colWidthClass(col)}`}
                          >
                            {displayColLabel(col)}
                          </th>
                        ))}
                        <th className="whitespace-nowrap px-4 py-3.5 text-center font-bold text-ink">
                          Execution Count
                        </th>
                        <th className="whitespace-nowrap px-4 py-3.5 text-center font-bold text-ink">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line bg-white">
                      {addingRow && (
                        <tr className="bg-brand-50/40 align-top">
                          <td className="whitespace-nowrap px-4 py-3.5 text-muted">
                            New
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-muted">—</td>
                          {orderColumns(activeSheet.columns).map((col) => (
                            <td key={col.key} className={`px-4 py-3.5 ${colWidthClass(col)}`}>
                              {isTestingPhaseCol(col) || isReleaseCol(col) ? (
                                <select
                                  value={newRowData[col.key] ?? ""}
                                  onChange={(e) =>
                                    setNewRowData((prev) => ({ ...prev, [col.key]: e.target.value }))
                                  }
                                  className="w-full min-w-[130px] rounded border border-brand-500 bg-white px-2.5 py-1.5 text-xs text-ink"
                                >
                                  <option value="">Select…</option>
                                  {(isTestingPhaseCol(col) ? TESTING_PHASES : RELEASE_MONTHS).map((opt) => (
                                    <option key={opt} value={opt}>{opt}</option>
                                  ))}
                                </select>
                              ) : (
                                <textarea
                                  rows={3}
                                  value={newRowData[col.key] ?? ""}
                                  onChange={(e) =>
                                    setNewRowData((prev) => ({ ...prev, [col.key]: e.target.value }))
                                  }
                                  className="w-full min-w-[200px] rounded border border-brand-500 bg-white px-2.5 py-1.5 text-xs text-ink"
                                />
                              )}
                            </td>
                          ))}
                          <td className="whitespace-nowrap px-4 py-3.5 text-center text-xs text-muted">—</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={saveNewRow}
                                disabled={savingRow}
                                className="inline-flex items-center gap-1 rounded bg-brand-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-brand-700"
                              >
                                <Check className="h-3 w-3" /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setAddingRow(false)}
                                className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-medium text-ink hover:bg-surface-alt"
                              >
                                <X className="h-3 w-3" /> Cancel
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}

                      {filteredRows.length === 0 && !addingRow ? (
                        <tr>
                          <td
                            colSpan={activeSheet.columns.length + 4}
                            className="px-4 py-8 text-center text-sm text-muted"
                          >
                            No matching test cases found.
                          </td>
                        </tr>
                      ) : (
                        filteredRows.map((row) => {
                          const isEditing = editingRowId === row.id;
                          return (
                            <tr key={row.id} className="align-top transition-colors hover:bg-canvas/60">
                              <td className="whitespace-nowrap px-4 py-3.5 text-muted">
                                {row.row_index}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5">
                                {row.linked_defect_id ? (
                                  <Link
                                    to={`/defects/${row.linked_defect_id}`}
                                    className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
                                  >
                                    <Bug className="h-3.5 w-3.5" />
                                    {row.linked_defect_code || `#${row.linked_defect_id}`}
                                  </Link>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                              {orderColumns(activeSheet.columns).map((col) => (
                                <td key={col.key} className={`px-4 py-3.5 text-ink ${colWidthClass(col)}`}>
                                  {isTestingPhaseCol(col) || isReleaseCol(col) ? (
                                    <select
                                      value={isEditing ? (editData[col.key] ?? "") : (row.data?.[col.key] ?? "")}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (isEditing) {
                                          setEditData((prev) => ({ ...prev, [col.key]: val }));
                                        } else {
                                          saveInlineSelect(row, col.key, isTestingPhaseCol(col) ? "Testing Phase" : "Release", val);
                                        }
                                      }}
                                      aria-label={isTestingPhaseCol(col) ? "Testing Phase" : "Release"}
                                      className="w-full min-w-[120px] rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-ink focus:border-brand-500 focus:outline-none"
                                    >
                                      <option value="">Select…</option>
                                      {(isTestingPhaseCol(col) ? TESTING_PHASES : RELEASE_MONTHS).map((opt) => (
                                        <option key={opt} value={opt}>{opt}</option>
                                      ))}
                                    </select>
                                  ) : isEditing ? (
                                    <textarea
                                      rows={3}
                                      value={editData[col.key] ?? ""}
                                      onChange={(e) =>
                                        setEditData((prev) => ({
                                          ...prev,
                                          [col.key]: e.target.value,
                                        }))
                                      }
                                      className="w-full min-w-[200px] rounded border border-brand-500 bg-white px-2.5 py-1.5 text-xs text-ink"
                                    />
                                  ) : (
                                    <div
                                      className="whitespace-pre-wrap break-words leading-relaxed"
                                      title={formatCellDisplay(col, row.data?.[col.key], row.row_index)}
                                    >
                                      {formatCellDisplay(col, row.data?.[col.key], row.row_index)}
                                    </div>
                                  )}
                                </td>
                              ))}
                              <td className="whitespace-nowrap px-4 py-3.5 text-center">
                                {(row.exec_count ?? 0) > 0 ? (
                                  <div className="inline-flex flex-wrap items-center justify-center gap-1 text-[11px] font-medium">
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700" title="Total executions">
                                      Exec: {row.exec_count}
                                    </span>
                                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700" title="Times passed">
                                      Pass: {row.pass_count ?? 0}
                                    </span>
                                    <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700" title="Times failed">
                                      Fail: {row.fail_count ?? 0}
                                    </span>
                                    {row.first_execution_status && (
                                      <span
                                        className={`rounded px-1.5 py-0.5 ${
                                          row.first_execution_status === "Pass"
                                            ? "bg-teal-50 text-teal-700"
                                            : "bg-amber-50 text-amber-700"
                                        }`}
                                        title="First-time execution result (used for FTPR)"
                                      >
                                        1st: {row.first_execution_status}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted">—</span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-center">
                                {isEditing ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => saveEditRow(row.id)}
                                      disabled={savingRow}
                                      className="inline-flex items-center gap-1 rounded bg-brand-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-brand-700"
                                    >
                                      <Check className="h-3 w-3" /> Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingRowId(null);
                                        setEditData({});
                                      }}
                                      className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-medium text-ink hover:bg-surface-alt"
                                    >
                                      <X className="h-3 w-3" /> Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => openExecModal(row)}
                                      className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-medium text-ink hover:bg-surface-alt"
                                      title="Execute Test Case"
                                    >
                                      <Play className="h-3 w-3" /> Execute
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => navigate(`/test-cases/rows/${row.id}/edit?project_id=${urlProjectId || ""}&sheet_id=${activeSheetId || ""}`)}
                                      className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-medium text-ink hover:bg-surface-alt"
                                      title="Edit Test Case"
                                    >
                                      <Pencil className="h-3 w-3" /> Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeletingRow(row)}
                                      className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
                                      title="Delete Test Case"
                                    >
                                      <Trash2 className="h-3 w-3" /> Delete
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          )}
        </div>
      )}

      {/* Test Case Execution Modal */}
      {execRow && activeSheet && (
        <Modal
          onClose={() => setExecRow(null)}
          title={`Execute Row #${execRow.row_index}`}
        >
          <div className="space-y-4">
            <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border border-line bg-surface-alt/40 p-3 text-xs">
              {activeSheet.columns.map((col) => (
                <div
                  key={col.key}
                  className="grid grid-cols-3 gap-2 border-b border-line/60 pb-1 last:border-0 last:pb-0"
                >
                  <div className="font-semibold text-muted">{displayColLabel(col)}</div>
                  <div className="col-span-2 whitespace-pre-wrap break-words text-ink">
                    {String(execRow.data?.[col.key] ?? "") || <span className="text-muted">—</span>}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3 border-t border-line pt-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Status</label>
                <div className="flex flex-wrap gap-2">
                  {["Pass", "Fail", "No Run", "Hold", "Need to clarify"].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setExecStatus(st)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        execStatus === st
                          ? "border-brand-600 bg-brand-600 text-white"
                          : "border-line bg-surface text-ink hover:bg-surface-alt"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                {execStatus === "Fail" && !execRow.linked_defect_id && (
                  <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                    Marking as Fail will automatically create a linked defect in Defect Management.
                  </p>
                )}
                {execRow.linked_defect_id && (
                  <p className="mt-1.5 text-xs text-muted">
                    Linked defect already exists:{" "}
                    <Link
                      to={`/defects/${execRow.linked_defect_id}`}
                      className="font-medium text-brand-600 hover:underline"
                    >
                      {execRow.linked_defect_code}
                    </Link>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="exec-actual-result" className="mb-1 block text-xs font-medium text-ink">
                  Actual Result
                </label>
                <textarea
                  id="exec-actual-result"
                  rows={3}
                  value={actualResult}
                  onChange={(e) => setActualResult(e.target.value)}
                  placeholder="Enter what you actually observed while testing..."
                  className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
                />
              </div>

              {execStatus === "Fail" && !execRow.linked_defect_id && !activeSheet.project_id && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    Project for Linked Defect
                  </label>
                  <select
                    value={fallbackProjectId}
                    onChange={(e) => setFallbackProjectId(e.target.value)}
                    className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setExecRow(null)}>
                Cancel
              </Button>
              <Button onClick={handleSaveExecution} disabled={savingExec}>
                {savingExec ? "Saving..." : "Save Execution"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {deleteProjectTarget && (
        <Modal
          onClose={() => setDeleteProjectTarget(null)}
          title={`Delete Test Cases for ${deleteProjectTarget.name}?`}
        >
          <p className="text-sm text-muted">
            This will remove all imported test case sheets for{" "}
            <strong>{deleteProjectTarget.name}</strong>. The project itself and its defects will
            not be deleted.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteProjectTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={handleDeleteProjectTestCases}
              disabled={deletingProject}
              className="bg-rose-600 hover:bg-rose-700"
            >
              {deletingProject ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </Modal>
      )}
      {deletingRow && (
        <ConfirmDialog
          title="Delete this test case?"
          variant="danger"
          confirmLabel="Move to Recycle Bin"
          message="This test case will be moved to the Recycle Bin and kept for 30 days so you can restore it anytime."
          onClose={() => setDeletingRow(null)}
          onConfirm={async () => {
            await testCaseService.deleteRow(deletingRow.id);
            setRows((prev) => prev.filter((r) => r.id !== deletingRow.id));
            setDeletingRow(null);
            loadSheets(activeSheetId);
            window.dispatchEvent(new Event("defecttrack:changed"));
            toast.success("Test case moved to Recycle Bin.");
          }}
        />
      )}
    </div>
  );
}
