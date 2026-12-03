import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckSquare, FileSpreadsheet, Square, Upload } from "lucide-react";
import Button from "../components/ui/Button";
import PageHeader from "../components/ui/PageHeader";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { testCaseService } from "../services/testCaseService";

export default function TestCasesImportPage() {
  const navigate = useNavigate();
  const { projects } = useAppData();
  const { showToast } = useToast();

  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [selectedSheets, setSelectedSheets] = useState([]);
  const [activePreviewSheet, setActivePreviewSheet] = useState(null);
  const [projectId, setProjectId] = useState("");
  const [reimportMode, setReimportMode] = useState("new_version");
  const [importing, setImporting] = useState(false);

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
      showToast(err.message || "Failed to preview Excel workbook.", "error");
    } finally {
      setLoadingPreview(false);
    }
  };

  const toggleSheet = (name) => {
    setSelectedSheets((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name],
    );
  };

  const selectAll = () => {
    if (!preview) return;
    setSelectedSheets(preview.sheets.map((s) => s.sheet_name));
  };

  const deselectAll = () => setSelectedSheets([]);

  const handleImport = async () => {
    if (!file || selectedSheets.length === 0) {
      showToast("Please select at least one sheet to import.", "error");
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
      window.dispatchEvent(new Event("defecttrack:testcases-updated"));
      showToast(`Imported ${imported.length} sheet(s) successfully.`, "success");
      if (imported.length > 0) {
        navigate(`/test-cases/sheets/${imported[0].id}`);
      }
    } catch (err) {
      showToast(err.message || "Import failed.", "error");
    } finally {
      setImporting(false);
    }
  };

  const currentSheetPreview = preview?.sheets.find((s) => s.sheet_name === activePreviewSheet);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import Test Cases from Excel"
        subtitle="Upload any multi-sheet Excel workbook (.xlsx / .xlsm). All sheets are read dynamically without fixed templates."
      />

      {/* Upload Box */}
      <div className="rounded-lg border border-line bg-surface p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-brand-500/60 bg-brand-500/5 px-5 py-4 hover:bg-brand-500/10">
            <Upload className="h-5 w-5 text-brand-600" />
            <div>
              <div className="text-sm font-medium text-ink">
                {file ? file.name : "Choose an Excel workbook (.xlsx, .xlsm)"}
              </div>
              <div className="text-xs text-muted">
                Original file structure, sheet names, and columns will be preserved.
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
      </div>

      {/* Sheet Selection & Preview */}
      {preview && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left: Sheet List */}
          <div className="rounded-lg border border-line bg-surface p-4 lg:col-span-1">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">
                Worksheets ({preview.sheets.length})
              </h2>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAll}
                  className="font-medium text-brand-600 hover:underline"
                >
                  Select All
                </button>
                <span className="text-muted">|</span>
                <button
                  type="button"
                  onClick={deselectAll}
                  className="font-medium text-muted hover:text-ink hover:underline"
                >
                  Deselect All
                </button>
              </div>
            </div>

            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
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
                      {sheet.total_rows} rows · {sheet.columns.length} cols
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Import Options */}
            <div className="mt-5 space-y-3 border-t border-line pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Link to Project (optional, used for defect creation)
                </label>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink"
                >
                  <option value="">-- Project Independent --</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  If Sheet Already Exists (Re-import)
                </label>
                <select
                  value={reimportMode}
                  onChange={(e) => setReimportMode(e.target.value)}
                  className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink"
                >
                  <option value="new_version">Import as New Version (keep existing)</option>
                  <option value="update_existing">Update Existing Imported Data</option>
                </select>
              </div>

              <Button
                onClick={handleImport}
                disabled={importing || selectedSheets.length === 0}
                className="w-full"
              >
                {importing
                  ? "Importing..."
                  : `Import ${selectedSheets.length} Selected Sheet(s)`}
              </Button>
            </div>
          </div>

          {/* Right: Sheet Content Preview */}
          <div className="rounded-lg border border-line bg-surface p-4 lg:col-span-2">
            {currentSheetPreview ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      Preview: {currentSheetPreview.sheet_name}
                    </h3>
                    <p className="text-xs text-muted">
                      Showing first {currentSheetPreview.preview_rows.length} of{" "}
                      {currentSheetPreview.total_rows} rows ({currentSheetPreview.columns.length}{" "}
                      columns)
                    </p>
                  </div>
                </div>

                {currentSheetPreview.columns.length === 0 ? (
                  <div className="rounded-md border border-dashed border-line p-8 text-center text-sm text-muted">
                    This worksheet is empty.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-md border border-line">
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
                          <tr key={idx} className="hover:bg-surface-alt/50">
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
              <div className="p-8 text-center text-sm text-muted">
                Select a worksheet on the left to preview its contents.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
