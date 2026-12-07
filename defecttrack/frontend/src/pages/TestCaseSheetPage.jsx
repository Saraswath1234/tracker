import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Bug, Check, CheckCircle2, Clock, Pencil, Play, Plus, Trash2, X, XCircle } from "lucide-react";
import Button from "../components/ui/Button";
import Modal from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import { Spinner } from "../components/ui/States";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { testCaseService } from "../services/testCaseService";

const STATUS_BADGE = {
  Pass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  Fail: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
  "Not Run": "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
};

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
  if (expIdx === -1 || actIdx === -1 || actIdx === expIdx + 1) return columns;
  const actCol = columns[actIdx];
  const withoutAct = columns.filter((_, i) => i !== actIdx);
  const newExpIdx = withoutAct.findIndex(isExpected);
  return [...withoutAct.slice(0, newExpIdx + 1), actCol, ...withoutAct.slice(newExpIdx + 1)];
};

const colWidthClass = (col) => {
  const name = `${col?.label || ""} ${col?.key || ""}`.toLowerCase();
  if (/step|scenario|expected|actual|precondition|description|comment|note|remark/.test(name)) {
    return "min-w-[290px] max-w-[440px]";
  }
  if (/module|feature|component|summary|title|data|input/.test(name)) {
    return "min-w-[170px] max-w-[260px]";
  }
  if (/id$|status|priority|result|type/.test(name)) {
    return "min-w-[115px] whitespace-nowrap";
  }
  return "min-w-[150px] max-w-[260px]";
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

export default function TestCaseSheetPage() {
  const { sheetId } = useParams();
  const { projects } = useAppData();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [sheet, setSheet] = useState(null);
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Inline row editing state
  const [editingRowId, setEditingRowId] = useState(null);
  const [editData, setEditData] = useState({});
  const [savingRow, setSavingRow] = useState(false);

  // Add row state
  const [addingRow, setAddingRow] = useState(false);
  const [newRowData, setNewRowData] = useState({});

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Row execution modal
  const [execRow, setExecRow] = useState(null);
  const [execStatus, setExecStatus] = useState("Not Run");
  const [actualResult, setActualResult] = useState("");
  const [comments, setComments] = useState("");
  const [fallbackProjectId, setFallbackProjectId] = useState("");
  const [savingExec, setSavingExec] = useState(false);

  const loadSheet = async () => {
    setLoading(true);
    try {
      const res = await testCaseService.getSheetDetail(sheetId);
      setSheet(res.sheet);
      setRows(res.rows);
    } catch (err) {
      showToast(err.message || "Failed to load test case sheet.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEditingRowId(null);
    setAddingRow(false);
    loadSheet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetId]);

  const startEditRow = (row) => {
    setEditingRowId(row.id);
    setEditData({ ...(row.data || {}) });
  };

  const cancelEditRow = () => {
    setEditingRowId(null);
    setEditData({});
  };

  const saveEditRow = async (rowId) => {
    setSavingRow(true);
    try {
      const updated = await testCaseService.updateRow(rowId, editData);
      setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditingRowId(null);
      setEditData({});
      showToast("Row saved.", "success");
    } catch (err) {
      showToast(err.message || "Failed to save row.", "error");
    } finally {
      setSavingRow(false);
    }
  };

  const startAddRow = () => {
    const empty = {};
    (sheet?.columns || []).forEach((c) => {
      empty[c.key] = "";
    });
    const autoId = nextTestCaseId(sheet?.columns, rows, sheet?.sheet_name);
    if (autoId) empty[autoId.key] = autoId.value;
    setNewRowData(empty);
    setAddingRow(true);
  };

  const saveNewRow = async () => {
    setSavingRow(true);
    try {
      const created = await testCaseService.addRow(sheet.id, newRowData);
      setRows((prev) => [...prev, created]);
      setAddingRow(false);
      setNewRowData({});
      showToast("Row added.", "success");
    } catch (err) {
      showToast(err.message || "Failed to add row.", "error");
    } finally {
      setSavingRow(false);
    }
  };

  const confirmDeleteRow = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await testCaseService.deleteRow(deleteTarget.id);
      setRows((prev) =>
        prev.filter((r) => r.id !== deleteTarget.id).map((r, i) => ({ ...r, row_index: i + 1 }))
      );
      setDeleteTarget(null);
      showToast("Row deleted.", "success");
    } catch (err) {
      showToast(err.message || "Failed to delete row.", "error");
    } finally {
      setDeleting(false);
    }
  };

  const openExecModal = (row) => {
    setExecRow(row);
    setExecStatus(row.execution_status || "Not Run");
    setActualResult(row.actual_result || "");
    setComments(row.comments || "");
    setFallbackProjectId(
      sheet?.project_id ? String(sheet.project_id) : projects[0]?.id ? String(projects[0].id) : "",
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
      window.dispatchEvent(new Event("defecttrack:testcases-updated"));
      if (updated.linked_defect_code && !execRow.linked_defect_id) {
        showToast(`Marked Fail — created linked defect ${updated.linked_defect_code}`, "success");
      } else {
        showToast("Execution updated.", "success");
      }
    } catch (err) {
      showToast(err.message || "Failed to update execution.", "error");
    } finally {
      setSavingExec(false);
    }
  };

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (statusFilter !== "ALL" && r.execution_status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return Object.values(r.data || {}).some((v) => String(v ?? "").toLowerCase().includes(q));
    });
  }, [rows, search, statusFilter]);

  if (loading) return <Spinner label="Loading test cases..." />;
  if (!sheet) return <div className="p-6 text-sm text-muted">Sheet not found.</div>;

  const passCount = rows.filter((r) => r.execution_status === "Pass").length;
  const failCount = rows.filter((r) => r.execution_status === "Fail").length;
  const notRunCount = rows.filter((r) => r.execution_status === "Not Run").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${sheet.sheet_name}${sheet.version > 1 ? ` (v${sheet.version})` : ""}`}
        subtitle={`Workbook: ${sheet.workbook_filename} · ${rows.length} rows · ${sheet.columns.length} columns`}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={startAddRow} disabled={addingRow}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add Row
            </Button>
            <Link to="/test-cases/import">
              <Button variant="secondary">Re-import</Button>
            </Link>
          </div>
        }
      />

      {/* Summary & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" /> Pass: {passCount}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-700 dark:text-rose-300">
            <XCircle className="h-3.5 w-3.5" /> Fail: {failCount}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-slate-500/30 bg-slate-500/10 px-2.5 py-1 text-slate-700 dark:text-slate-300">
            <Clock className="h-3.5 w-3.5" /> Not Run: {notRunCount}
          </span>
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
            <option value="Not Run">Not Run</option>
            <option value="Pass">Pass</option>
            <option value="Fail">Fail</option>
          </select>
        </div>
      </div>

      {/* Editable Dynamic Table with Horizontal & Vertical Scrolling */}
      <div className="max-h-[70vh] overflow-auto rounded-lg border border-line bg-surface">
        <table className="min-w-max w-full divide-y divide-line text-left text-xs">
          <thead className="sticky top-0 z-20 bg-surface-alt shadow-sm">
            <tr>
              <th className="sticky left-0 z-30 bg-slate-100 dark:bg-navy-800 px-3 py-2.5 font-semibold text-muted">#</th>
              <th className="whitespace-nowrap px-3 py-2.5 font-semibold text-ink">Execution</th>
              <th className="whitespace-nowrap px-3 py-2.5 font-semibold text-ink">Linked Defect</th>
              {orderColumns(sheet.columns).map((col) => (
                <th key={col.key} className={`whitespace-nowrap px-3.5 py-2.5 font-semibold text-ink ${colWidthClass(col)}`}>
                  {displayColLabel(col)}
                </th>
              ))}
              <th className="sticky right-0 z-30 border-l border-line bg-slate-100 dark:bg-navy-800 px-3 py-2.5 text-right font-semibold text-ink">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {addingRow && (
              <tr className="bg-brand-500/5 align-top">
                <td className="sticky left-0 bg-surface px-3 py-2 text-muted">New</td>
                <td className="px-3 py-2 text-muted">Not Run</td>
                <td className="px-3 py-2 text-muted">—</td>
                {orderColumns(sheet.columns).map((col) => (
                  <td key={col.key} className={`px-3 py-2 ${colWidthClass(col)}`}>
                    <textarea
                      rows={3}
                      value={newRowData[col.key] ?? ""}
                      onChange={(e) =>
                        setNewRowData((prev) => ({ ...prev, [col.key]: e.target.value }))
                      }
                      className="w-full min-w-[200px] rounded border border-brand-500 bg-surface px-2.5 py-1.5 text-xs text-ink"
                    />
                  </td>
                ))}
                <td className="sticky right-0 whitespace-nowrap bg-surface px-3 py-2 text-right">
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
                <td colSpan={sheet.columns.length + 4} className="px-4 py-8 text-center text-sm text-muted">
                  No matching test cases found.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const isEditing = editingRowId === row.id;
                return (
                  <tr key={row.id} className="hover:bg-surface-alt/50 align-top">
                    <td className="sticky left-0 bg-white dark:bg-navy-900 px-3 py-3 text-muted">{row.row_index}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          STATUS_BADGE[row.execution_status] || STATUS_BADGE["Not Run"]
                        }`}
                      >
                        {row.execution_status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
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
                    {orderColumns(sheet.columns).map((col) => (
                      <td key={col.key} className={`px-3.5 py-3 text-ink ${colWidthClass(col)}`}>
                        {isEditing ? (
                          <textarea
                            rows={3}
                            value={editData[col.key] ?? ""}
                            onChange={(e) =>
                              setEditData((prev) => ({ ...prev, [col.key]: e.target.value }))
                            }
                            className="w-full min-w-[200px] rounded border border-brand-500 bg-surface px-2.5 py-1.5 text-xs text-ink"
                          />
                        ) : (
                          <div
                            className="whitespace-pre-wrap break-words leading-relaxed"
                            title={String(row.data?.[col.key] ?? "")}
                          >
                            {String(row.data?.[col.key] ?? "")}
                          </div>
                        )}
                      </td>
                    ))}
                    <td className="sticky right-0 whitespace-nowrap border-l border-line bg-white dark:bg-navy-900 px-3 py-2.5 text-right">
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
                            onClick={cancelEditRow}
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
                            onClick={() => startEditRow(row)}
                            className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-medium text-ink hover:bg-surface-alt"
                            title="Edit Row"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(row)}
                            className="inline-flex items-center gap-1 rounded border border-rose-500/30 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-500/10"
                            title="Delete Row"
                          >
                            <Trash2 className="h-3 w-3" />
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

      {/* Test Case Execution Modal */}
      <Modal
        open={Boolean(execRow)}
        onClose={() => setExecRow(null)}
        title={execRow ? `Execute Row #${execRow.row_index}` : ""}
      >
        {execRow && (
          <div className="space-y-4">
            <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border border-line bg-surface-alt/40 p-3 text-xs">
              {sheet.columns.map((col) => (
                <div key={col.key} className="grid grid-cols-3 gap-2 border-b border-line/60 pb-1 last:border-0 last:pb-0">
                  <div className="font-semibold text-muted">{displayColLabel(col)}</div>
                  <div className="col-span-2 whitespace-pre-wrap break-words text-ink">
                    {String(execRow.data?.[col.key] ?? "") || <span className="text-muted">—</span>}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3 border-t border-line pt-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Execution Status</label>
                <div className="flex gap-2">
                  {["Not Run", "Pass", "Fail"].map((st) => (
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
                    <Link to={`/defects/${execRow.linked_defect_id}`} className="font-medium text-brand-600 hover:underline">
                      {execRow.linked_defect_code}
                    </Link>
                  </p>
                )}
              </div>

              {execStatus === "Fail" && !execRow.linked_defect_id && !sheet.project_id && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Project for Linked Defect</label>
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

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Actual Result</label>
                <textarea
                  rows={2}
                  value={actualResult}
                  onChange={(e) => setActualResult(e.target.value)}
                  className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink"
                  placeholder="Enter observed actual result..."
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Comments</label>
                <textarea
                  rows={2}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink"
                  placeholder="Optional tester comments..."
                />
              </div>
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
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Row?"
      >
        <p className="text-sm text-muted">
          Are you sure you want to delete Row #{deleteTarget?.row_index}? This cannot be undone.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button onClick={confirmDeleteRow} disabled={deleting} className="bg-rose-600 hover:bg-rose-700">
            {deleting ? "Deleting..." : "Delete"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
