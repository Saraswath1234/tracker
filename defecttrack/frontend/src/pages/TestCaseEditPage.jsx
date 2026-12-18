import { Bug, Save } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import Button from "../components/ui/Button";
import { BackButton } from "../components/ui/PageHeader";
import { ErrorBanner, Spinner } from "../components/ui/States";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { testCaseService } from "../services/testCaseService";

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
  return label || col?.key || "";
};

const isLongField = (col) =>
  /step|scenario|expected|actual|precondition|description|comment|note|remark/i.test(
    `${col?.label || ""} ${col?.key || ""}`,
  );

export default function TestCaseEditPage() {
  const { rowId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const { data, loading, error, reload } = useAsync(
    () => testCaseService.getRow(rowId),
    [rowId],
  );

  const [formData, setFormData] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data?.row?.data) {
      setFormData({ ...data.row.data });
    }
  }, [data]);

  const columns = useMemo(() => {
    let cols = data?.columns || [];
    if (!cols.some(isTestingPhaseCol)) {
      cols = [...cols, { key: "Testing Phase", label: "Testing Phase", order: cols.length }];
    }
    if (!cols.some(isReleaseCol)) {
      cols = [...cols, { key: "Release", label: "Release", order: cols.length }];
    }
    return cols;
  }, [data]);

  const projectId = data?.project_id || searchParams.get("project_id") || "";
  const sheetId = data?.sheet_id || searchParams.get("sheet_id") || "";
  const backUrl = projectId
    ? `/test-cases?project_id=${projectId}${sheetId ? `&sheet_id=${sheetId}` : ""}`
    : "/test-cases";

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await testCaseService.updateRow(rowId, formData);
      toast.success("Test case updated.");
      navigate(backUrl);
    } catch (err) {
      toast.error(err.message || "Failed to update test case.");
    }
    setSaving(false);
  };

  if (loading && !data) return <Spinner label="Loading test case" />;
  if (error && !data) {
    return (
      <>
        <BackButton fallback={backUrl} />
        <ErrorBanner message={error} onRetry={reload} />
      </>
    );
  }

  const row = data?.row;
  const tcIdCol = columns.find((c) => /test\s*case\s*id|tc\s*id|^id$/i.test(String(c?.label || c?.key || "").trim()));
  const tcId = tcIdCol ? formData[tcIdCol.key] || row?.data?.[tcIdCol.key] : null;

  return (
    <div className="mx-auto max-w-5xl">
      <BackButton fallback={backUrl} label="Back to Test Cases" />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-ink">
            {tcId ? `Edit Test Case · ${tcId}` : `Edit Test Case #${row?.row_index ?? rowId}`}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Sheet: <span className="font-medium text-ink">{data?.sheet_name}</span>
          </p>
        </div>
        {row?.linked_defect_id && (
          <Link
            to={`/defects/${row.linked_defect_id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100"
          >
            <Bug className="h-3.5 w-3.5" />
            Linked Defect: {row.linked_defect_code || `#${row.linked_defect_id}`}
          </Link>
        )}
      </div>

      <form onSubmit={handleSave} className="card p-6">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {columns.map((col) => {
            const label = displayColLabel(col);
            const value = formData[col.key] ?? "";
            const isPhase = isTestingPhaseCol(col);
            const isRel = isReleaseCol(col);
            const long = isLongField(col);

            return (
              <div key={col.key} className={long ? "md:col-span-2" : ""}>
                <label htmlFor={`tc-field-${col.key}`} className="label">
                  {label}
                </label>
                {isPhase || isRel ? (
                  <select
                    id={`tc-field-${col.key}`}
                    className="input"
                    value={value}
                    onChange={(e) => setFormData((prev) => ({ ...prev, [col.key]: e.target.value }))}
                  >
                    <option value="">{isPhase ? "Select Testing Phase…" : "Select Release…"}</option>
                    {(isPhase ? TESTING_PHASES : RELEASE_MONTHS).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                ) : long ? (
                  <textarea
                    id={`tc-field-${col.key}`}
                    rows={4}
                    className="input"
                    value={value}
                    onChange={(e) => setFormData((prev) => ({ ...prev, [col.key]: e.target.value }))}
                  />
                ) : (
                  <input
                    id={`tc-field-${col.key}`}
                    type="text"
                    className="input"
                    value={value}
                    onChange={(e) => setFormData((prev) => ({ ...prev, [col.key]: e.target.value }))}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-4">
          <Button type="button" variant="secondary" onClick={() => navigate(backUrl)}>
            Cancel
          </Button>
          <Button type="submit" icon={Save} loading={saving}>
            Save Changes
          </Button>
        </div>
      </form>
    </div>
  );
}
