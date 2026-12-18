import { Bug, Download, FileDown, FileUp, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import DefectTable, { DELETE_DEFECT_MESSAGE, RCA_OPTIONS } from "../components/defects/DefectTable";
import Button from "../components/ui/Button";
import { Tabs } from "../components/ui/Form";
import Modal, { ConfirmDialog } from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { Pagination } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useAsync, useDebounce } from "../hooks/useAsync";
import { downloadFile } from "../services/api";
import { defectService } from "../services/dataService";
import { qs } from "../utils/format";

const FILTER_KEYS = ["search", "project_id", "module", "priority_id", "severity", "testing_phase", "rca", "source", "status_id", "tester"];
const TESTING_PHASES = ["In-Sprint", "End to End", "UAT", "Production"];
const TEXT_FILTERS = ["search", "module", "tester"];

function ImportDialog({ project, onClose, onDone }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true); setError(null); setResult(null);
    try {
      const r = await defectService.importFile(file, project.id);
      setResult(r);
      if (r.created) { toast.success(`Imported ${r.created} defect(s) into ${project.name}.`); onDone(); }
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <Modal title={`Import defects into ${project.name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{result?.created ? "Done" : "Cancel"}</Button>
        {!result?.created && <Button icon={FileDown} loading={busy} disabled={!file} onClick={run}>Import</Button>}</>}>
      <div className="space-y-4 text-sm">
        <p className="text-muted">Upload an Excel (<code className="text-xs">.xlsx</code>) sheet or a Client Word document (<code className="text-xs">.docx</code>) for <b>{project.name}</b>. Word documents are automatically tagged as <b>Client Defects</b>.</p>
        <Button variant="secondary" icon={Download} onClick={() => downloadFile(`/api/defects/import-template?project_id=${project.id}`, `${project.code.toLowerCase()}-defect-import-template.xlsx`).catch((e) => setError(e.message))}>Download template</Button>
        <div>
          <label className="label" htmlFor="import-file">Workbook (.xlsx) or Word (.docx)</label>
          <input id="import-file" type="file" accept=".xlsx,.docx" onChange={(e) => { setFile(e.target.files[0] || null); setResult(null); }}
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-white file:px-3 file:py-1.5 file:text-sm" />
        </div>
        <ErrorBanner message={error} />
        {result?.created > 0 && <p className="rounded-md bg-success-50 px-3 py-2 text-success-600">Created {result.codes.join(", ")}.</p>}
        {result?.errors?.length > 0 && (
          <div className="max-h-56 overflow-y-auto rounded-md border border-danger-600/30 bg-danger-50 p-3 text-danger-600">
            <p className="mb-2 font-medium">Nothing was imported. Fix these rows and try again:</p>
            <ul className="space-y-1">{result.errors.map((e) => <li key={e.row}>Row {e.row}: {e.errors.join("; ")}</li>)}</ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function DefectsPage({ forcedSource = null }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const { priorities, statuses, severities, projects, projectId: topProject, setProjectId } = useAppData();
  // Text filters are typed into local state and written to the URL after a short pause.
  const [texts, setTexts] = useState(() => Object.fromEntries(TEXT_FILTERS.map((k) => [k, params.get(k) || ""])));
  const debounced = useDebounce(texts);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || ""]));
  if (forcedSource) f.source = forcedSource;
  const selectedProject = projects.find((p) => String(p.id) === f.project_id) || null;
  const prevTopRef = useRef(topProject);

  // Defect Management always scopes to one project at a time (never mixes projects).
  useEffect(() => {
    if (!projects.length) return;
    const topChanged = prevTopRef.current !== topProject;
    prevTopRef.current = topProject;
    if (topChanged && topProject !== "all" && topProject !== f.project_id) {
      update({ project_id: topProject }, true);
    } else if (!selectedProject) {
      const fallback = topProject !== "all" && projects.some((p) => String(p.id) === topProject) ? topProject : String(projects[0].id);
      update({ project_id: fallback }, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, topProject, selectedProject]);
  useEffect(() => setTexts((t) => ({ ...t, search: params.get("search") || "" })), [params.get("search")]); // global search
  useEffect(() => {
    const changed = Object.fromEntries(TEXT_FILTERS.filter((k) => debounced[k] !== (params.get(k) || "")).map((k) => [k, debounced[k]]));
    if (Object.keys(changed).length) update(changed);
  }, [debounced]); // eslint-disable-line

  const sort = params.get("sort") || "updated_at";
  const order = params.get("order") || "desc";
  const page = Number(params.get("page") || 1);
  const pageSize = Number(params.get("page_size") || 20);

  function update(changes, replace = false) {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v === "" || v == null ? next.delete(k) : next.set(k, v)));
    if (!("page" in changes)) next.delete("page");
    setParams(next, { replace });
  }
  const onSort = (field) => update({ sort: field, order: sort === field && order === "asc" ? "desc" : "asc" });

  const query = useMemo(() => ({ ...f, sort, order, page, page_size: pageSize }), [params.toString()]); // eslint-disable-line
  const { data, loading, error, reload } = useAsync(
    () => (selectedProject ? defectService.list(query) : Promise.resolve(null)),
    [query, Boolean(selectedProject)],
  );

  useEffect(() => {
    const refresh = () => reload({ quiet: true });
    const t = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("defecttrack:changed", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("defecttrack:changed", refresh);
    };
  }, [reload]);

  const activeFilters = FILTER_KEYS.filter((k) => k !== "project_id" && k !== "source" && f[k]).length;
  const activeStatusName = statuses.find((s) => String(s.id) === String(f.status_id))?.name;
  const activePriorityName = priorities.find((p) => String(p.id) === String(f.priority_id))?.name;
  const countParts = [activeStatusName, activePriorityName, f.severity, f.testing_phase, f.rca].filter(Boolean);
  const countLabel = countParts.length ? countParts.join(" · ") : (f.source === "CLIENT" ? "Client Total" : f.source === "QA" ? "QA Team Total" : "Total");
  const canCreate = hasPermission("defects.create");
  const canDelete = hasPermission("records.delete");
  const canEdit = canCreate || canDelete;

  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const toggleSelect = (id) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const toggleSelectAll = () => {
    const pageIds = (data?.items || []).map((d) => d.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : pageIds);
  };

  const select = (key, label, options, valueKey = "id", labelKey = "name", disabled = false) => (
    <select aria-label={label} className="input" value={f[key]} disabled={disabled} onChange={(e) => update({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {options.map((o) => <option key={o[valueKey]} value={o[valueKey]}>{o[labelKey]}</option>)}
    </select>
  );

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            <span>Defect Management</span>
            {data?.total != null && (
              <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-brand-700">
                {countLabel}: {data.total}
              </span>
            )}
          </span>
        }
        description={selectedProject ? `Project-wise defects, export and import for ${selectedProject.name}.` : "Choose a project to view, export or import its defects."}
        actions={selectedProject && <>
          {selectedIds.length > 0 && (
            <Button variant="danger" icon={Trash2} onClick={() => setBulkDeleting(true)}>
              Delete ({selectedIds.length})
            </Button>
          )}
          <Button variant="secondary" icon={FileUp} onClick={() => downloadFile(`/api/defects/export${qs(f)}`, `${selectedProject.code.toLowerCase()}-defects.xlsx`).catch((e) => toast.error(e.message))}>Export to Excel</Button>
          {canCreate && <Button variant="secondary" icon={FileDown} onClick={() => setImporting(true)}>Import</Button>}
          {canCreate && <Button icon={Plus} onClick={() => navigate(`/projects/${selectedProject.id}/defects/new`)}>Add defect</Button>}
          {bulkDeleting && (
        <ConfirmDialog
          title={`Delete ${selectedIds.length} defect(s)?`}
          variant="danger"
          confirmLabel={`Delete ${selectedIds.length}`}
          message={DELETE_DEFECT_MESSAGE}
          onClose={() => setBulkDeleting(false)}
          onConfirm={async () => {
            for (const id of selectedIds) {
              await defectService.remove(id);
            }
            toast.success(`Deleted ${selectedIds.length} defect(s).`);
            setSelectedIds([]);
            setBulkDeleting(false);
            reload();
          }}
        />
      )}
    </>} />

      {!forcedSource && (
        <Tabs
          tabs={[
            { id: "", label: "All Defects" },
            { id: "QA", label: "QA Team Defects" },
            { id: "CLIENT", label: "Client Defects" },
          ]}
          active={f.source || ""}
          onChange={(src) => update({ source: src })}
        />
      )}

      <div className="card mb-4 p-4">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input className="input pl-9" placeholder="Search by defect ID or summary" value={texts.search} onChange={(e) => setTexts({ ...texts, search: e.target.value })} aria-label="Search defects" />
          </div>
          <button
            type="button"
            onClick={() =>
              update(
                sort === "created_at" && order === "desc"
                  ? { sort: "", order: "" }
                  : { sort: "created_at", order: "desc" },
              )
            }
            className={`inline-flex shrink-0 items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
              sort === "created_at" && order === "desc"
                ? "border-brand-600 bg-brand-600 text-white"
                : "border-line bg-white text-ink hover:bg-canvas"
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${sort === "created_at" && order === "desc" ? "bg-white" : "bg-brand-600"}`} />
            Newly Added (New → Old)
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <select aria-label="Project" className="input" value={f.project_id} onChange={(e) => { update({ project_id: e.target.value }); setProjectId(e.target.value); }}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {select("priority_id", "All priorities", priorities)}
          <select
            aria-label="All severities"
            className="input"
            value={f.severity}
            onChange={(e) => update({ severity: e.target.value })}
          >
            <option value="">All severities</option>
            {severities.map((s) => (
              <option key={s.name} value={s.name}>{s.name}</option>
            ))}
          </select>
          {select("status_id", "All status", statuses)}
          <select
            aria-label="All Testing Phases"
            className="input"
            value={f.testing_phase}
            onChange={(e) => update({ testing_phase: e.target.value })}
          >
            <option value="">All Testing Phases</option>
            {TESTING_PHASES.map((ph) => (
              <option key={ph} value={ph}>{ph}</option>
            ))}
          </select>
          <select
            aria-label="All RCA"
            className="input"
            value={f.rca}
            onChange={(e) => update({ rca: e.target.value })}
          >
            <option value="">All RCA</option>
            {RCA_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
          <input className="input" placeholder="Module" aria-label="Filter by module" value={texts.module} onChange={(e) => setTexts({ ...texts, module: e.target.value })} />
          <input className="input" placeholder="Tester" aria-label="Filter by tester" value={texts.tester} onChange={(e) => setTexts({ ...texts, tester: e.target.value })} />
        </div>
        {activeFilters > 0 && (
          <button onClick={() => { setTexts(Object.fromEntries(TEXT_FILTERS.map((k) => [k, ""]))); update(Object.fromEntries(FILTER_KEYS.filter((k) => k !== "project_id" && k !== "source").map((k) => [k, ""]))); }}
            className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
            <X className="h-3.5 w-3.5" /> Clear {activeFilters} filter{activeFilters > 1 ? "s" : ""}
          </button>
        )}
      </div>

      <ErrorBanner message={error} onRetry={reload} />
      <div className="card overflow-hidden">
        {!selectedProject ? (
          <EmptyState icon={Bug} title="No projects available">Ask your test lead to add you to a project.</EmptyState>
        ) : loading || !data ? <Spinner label="Loading defects" /> : data.items.length === 0 ? (
          <EmptyState icon={Bug} title={activeFilters ? "No defects match these filters" : `No defects in ${selectedProject.name} yet`}
            action={!activeFilters && canCreate && <Button icon={Plus} onClick={() => navigate(`/projects/${selectedProject.id}/defects/new`)}>Add defect</Button>}>
            {activeFilters ? "Try removing a filter or searching for something else." : `Use Add defect or Import to add the first defect to ${selectedProject.name}.`}
          </EmptyState>
        ) : (
          <>
            <DefectTable items={data.items} sort={sort} order={order} onSort={onSort} loading={loading} showProject={false}
              canEdit={canEdit} canDelete={canDelete} onDelete={setDeleting} onUpdated={() => reload({ quiet: true })}
              selectedIds={selectedIds} onToggle={toggleSelect} onToggleAll={toggleSelectAll} />
            <Pagination page={page} pageSize={pageSize} total={data.total} onPage={(p) => update({ page: p })} onPageSize={(n) => update({ page_size: n })} />
            {bulkDeleting && (
        <ConfirmDialog
          title={`Delete ${selectedIds.length} defect(s)?`}
          variant="danger"
          confirmLabel={`Delete ${selectedIds.length}`}
          message={DELETE_DEFECT_MESSAGE}
          onClose={() => setBulkDeleting(false)}
          onConfirm={async () => {
            for (const id of selectedIds) {
              await defectService.remove(id);
            }
            toast.success(`Deleted ${selectedIds.length} defect(s).`);
            setSelectedIds([]);
            setBulkDeleting(false);
            reload();
          }}
        />
      )}
    </>
        )}
      </div>
      {importing && selectedProject && <ImportDialog project={selectedProject} onClose={() => setImporting(false)} onDone={reload} />}
      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.defect_code}?`} variant="danger" confirmLabel="Delete defect"
          message={DELETE_DEFECT_MESSAGE}
          onClose={() => setDeleting(null)}
          onConfirm={async () => { await defectService.remove(deleting.id); toast.success(`${deleting.defect_code} deleted.`); reload(); }} />
      )}
      {bulkDeleting && (
        <ConfirmDialog
          title={`Delete ${selectedIds.length} defect(s)?`}
          variant="danger"
          confirmLabel={`Delete ${selectedIds.length}`}
          message={DELETE_DEFECT_MESSAGE}
          onClose={() => setBulkDeleting(false)}
          onConfirm={async () => {
            for (const id of selectedIds) {
              await defectService.remove(id);
            }
            toast.success(`Deleted ${selectedIds.length} defect(s).`);
            setSelectedIds([]);
            setBulkDeleting(false);
            reload();
          }}
        />
      )}
    </>
  );
}
