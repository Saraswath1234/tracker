import { Check, CheckCircle2, ClipboardCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { RETEST_META } from "../components/defects/historyText";
import { PriorityBadge } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/Modal";
import { ProjectFilter } from "../components/ui/Form";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorBanner, Spinner } from "../components/ui/States";
import { TableShell, Th, rowClass, theadClass } from "../components/ui/Table";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { defectService } from "../services/dataService";
import { fmtDateTime, timeAgo } from "../utils/format";

export default function PendingRetestPage() {
  const { projectId, selectedProject } = useAppData();
  const navigate = useNavigate();
  const toast = useToast();
  const pid = projectId === "all" ? null : projectId;
  const { data, loading, error, reload, setData } = useAsync(() => defectService.pendingRetest(pid), [pid]);
  const [dialog, setDialog] = useState(null);

  const retestLabel = (d) => d.previous_failures ? `Awaiting retest · failed ${d.previous_failures}×` : "Awaiting first retest";

  return (
    <>
      <PageHeader
        title="Pending Retest"
        description={`Fixes waiting for verification${selectedProject ? ` in ${selectedProject.name}` : ""}. Highest priority first.`}
        actions={<ProjectFilter />}
      />
      <ErrorBanner message={error} onRetry={reload} />
      <div className="card overflow-hidden">
        {loading && !data ? <Spinner /> : data?.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title="Nothing waiting for retest">
            When a developer marks a defect Ready for Retest, it appears here.
          </EmptyState>
        ) : (
          <TableShell>
            <thead className={theadClass}>
              <tr><Th>Defect ID</Th><Th>Project</Th><Th className="min-w-[220px]">Summary</Th><Th>Priority</Th><Th>Developer</Th><Th>Fixed</Th><Th>Retest status</Th><Th className="min-w-[180px]">Developer comment</Th><Th className="text-right">Actions</Th></tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.id} className={rowClass}>
                  <td className="whitespace-nowrap px-4 py-3 font-medium"><Link to={`/defects/${d.id}`} className="text-brand-600 hover:underline">{d.defect_code}</Link></td>
                  <td className="px-4 py-3">{d.project.name}</td>
                  <td className="px-4 py-3"><Link to={`/defects/${d.id}`} className="line-clamp-2 hover:text-brand-600">{d.summary}</Link></td>
                  <td className="px-4 py-3"><PriorityBadge name={d.priority.name} /></td>
                  <td className="whitespace-nowrap px-4 py-3">{d.developer_name || "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted" title={fmtDateTime(d.fixed_at)}>{d.fixed_at ? timeAgo(d.fixed_at) : "—"}</td>
                  <td className={`whitespace-nowrap px-4 py-3 text-xs ${d.previous_failures ? "text-danger-600" : "text-muted"}`}>{retestLabel(d)}</td>
                  <td className="px-4 py-3 text-sm text-ink">{d.developer_comment || <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button variant="danger" className="px-2.5 py-1.5" icon={XCircle} onClick={() => setDialog({ d, result: "FAIL" })}>Open</Button>
                      <Button variant="secondary" className="border-brand-600/40 px-2.5 py-1.5 text-brand-700 hover:bg-brand-50" icon={Check} onClick={async () => {
                        try {
                          await defectService.retest(d.id, "ACCEPT", "Accepted");
                          toast.success(`${d.defect_code} moved to Accepted.`);
                          reload();
                        } catch (err) {
                          toast.error(err.message);
                        }
                      }}>Accept</Button>
                      <Button className="bg-success-600 px-2.5 py-1.5 hover:bg-success-600/90" icon={CheckCircle2} onClick={() => setDialog({ d, result: "PASS" })}>Closed</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </div>
      {dialog && (() => {
        const meta = RETEST_META[dialog.result];
        return (
          <ConfirmDialog
            title={`${meta.title} · ${dialog.d.defect_code}`}
            variant={meta.variant} confirmLabel={meta.confirm}
            message={`${dialog.d.summary} — ${meta.message}`}
            commentLabel={meta.commentLabel} commentRequired
            onClose={() => setDialog(null)}
            onConfirm={async (c) => {
              await defectService.retest(dialog.d.id, dialog.result, c);
              setData(data.filter((x) => x.id !== dialog.d.id));
              toast.success(`${dialog.d.defect_code} ${meta.toast}.`);
              navigate(`/projects/${dialog.d.project.id}`);
            }} />
        );
      })()}
    </>
  );
}
