import { Check, CheckCircle2, ExternalLink, Pencil, Send, Trash2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AttachmentGallery, ScreenshotPicker } from "../components/defects/Screenshots";
import { DELETE_DEFECT_MESSAGE } from "../components/defects/DefectTable";
import { RETEST_META, findLastEdit } from "../components/defects/historyText";
import { PriorityBadge, StatusBadge } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/Modal";
import { BackButton } from "../components/ui/PageHeader";
import { ErrorBanner, Spinner } from "../components/ui/States";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { defectService } from "../services/dataService";
import { fmtDateTime, initials } from "../utils/format";

function Section({ title, children, action }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>{action}
      </div>
      {children}
    </section>
  );
}

function Info({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm">{children || <span className="text-muted">—</span>}</dd>
    </div>
  );
}

const Prose = ({ text }) => (text ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p> : <p className="text-sm text-muted">Not provided.</p>);

export default function DefectDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { data: d, loading, error, setData, reload } = useAsync(() => defectService.get(id), [id]);
  useEffect(() => {
    if (d?.id) window.dispatchEvent(new Event("defecttrack:changed"));
  }, [d?.id]);
  const [dialog, setDialog] = useState(null);
  const [comment, setComment] = useState("");
  const [posting, setPosting] = useState(false);
  const [newFiles, setNewFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [devChoice, setDevChoice] = useState("Fixed");
  const [devNote, setDevNote] = useState("");
  const [sendingRetest, setSendingRetest] = useState(false);

  if (loading && !d) return <Spinner label="Loading defect" />;
  if (error && !d) return <><BackButton fallback="/defects" /><ErrorBanner message={error} onRetry={reload} /></>;

  const p = d.permissions;
  const isDeveloper = user.role.code === "DEVELOPER";
  const retestTransition = isDeveloper && !p.can_retest ? p.transitions.find((t) => t.code === "READY_FOR_RETEST") : null;
  const otherTransitions = !p.can_retest ? p.transitions.filter((t) => t.code !== "READY_FOR_RETEST") : [];
  const lastEdit = findLastEdit(d.history);
  const sendToTester = async (e) => {
    e.preventDefault();
    const finalNote =
      devChoice === "Fixed"
        ? "Fixed"
        : devChoice === "Rejected"
          ? `Rejected: ${devNote.trim()}`
          : devNote.trim();
    if ((devChoice !== "Fixed" && !devNote.trim()) || !retestTransition) return;
    setSendingRetest(true);
    try {
      const updated = await defectService.transition(d.id, retestTransition.to_status_id, finalNote);
      setData(updated);
      setDevNote("");
      toast.success(`${d.defect_code} sent to tester for retest.`);
      navigate(`/projects/${d.project.id}`);
    } catch (err) { toast.error(err.message); }
    setSendingRetest(false);
  };
  const postComment = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    setPosting(true);
    try { await defectService.comment(d.id, comment.trim()); setComment(""); await reload({ quiet: true }); toast.success("Comment added."); }
    catch (err) { toast.error(err.message); }
    setPosting(false);
  };
  const upload = async () => {
    setUploading(true);
    try { await defectService.upload(d.id, newFiles); setNewFiles([]); await reload({ quiet: true }); toast.success("Screenshots added."); }
    catch (err) { toast.error(err.message); }
    setUploading(false);
  };

  return (
    <>
      <BackButton fallback="/defects" />
      <header className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-semibold text-brand-700">{d.defect_code}</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-xs font-medium text-muted">Status:</span>
              <StatusBadge name={d.status.name} />
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-xs font-medium text-muted">Priority:</span>
              <PriorityBadge name={d.priority.name} />
            </span>
            {d.sla_breached && <span className="rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-600">Past SLA · open {d.age_days} days</span>}
          </div>
          <h1 className="sr-only">{d.summary}</h1>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {lastEdit?.actor?.full_name && (
            <span className="text-xs text-muted">
              Last edited: <strong className="font-medium text-ink">{lastEdit.actor.full_name}</strong>
            </span>
          )}
          <div className="flex flex-wrap gap-2">
          {p.can_retest && <>
            <Button variant="danger" icon={XCircle} onClick={() => setDialog({ kind: "retest", result: "FAIL" })}>Open</Button>
            <Button variant="secondary" icon={Check} className="border-brand-600/40 text-brand-700 hover:bg-brand-50" onClick={() => setDialog({ kind: "retest", result: "ACCEPT" })}>Accept</Button>
            <Button icon={CheckCircle2} className="bg-success-600 hover:bg-success-600/90" onClick={() => setDialog({ kind: "retest", result: "PASS" })}>Closed</Button>
          </>}
          {!p.can_retest && otherTransitions.map((t) => (
            <Button key={t.to_status_id} variant="secondary" onClick={() => setDialog({ kind: "transition", t })}>
              <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />Move to {t.name}
            </Button>
          ))}
            {p.can_edit && <Button variant="secondary" icon={Pencil} onClick={() => navigate(`/defects/${d.id}/edit`)}>Edit</Button>}
            {p.can_delete && <Button variant="ghost" icon={Trash2} className="text-danger-600" onClick={() => setDialog({ kind: "delete" })}>Delete</Button>}
          </div>
        </div>
      </header>

      <div className={d.retests.length > 0 ? "grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]" : ""}>
        <div className="space-y-6">
          {retestTransition && (
            <Section title="Send to tester for retest">
              <form onSubmit={sendToTester} className="space-y-3">
                <div className="flex flex-wrap gap-4" role="radiogroup" aria-label="Developer resolution">
                  {["Fixed", "Rejected", "Other"].map((opt) => (
                    <label key={opt} className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                      <input
                        type="radio"
                        name="dev-choice"
                        value={opt}
                        checked={devChoice === opt}
                        onChange={() => setDevChoice(opt)}
                        className="h-4 w-4 accent-brand-600"
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
                {(devChoice === "Rejected" || devChoice === "Other") && (
                  <>
                    <label htmlFor="dev-retest-note" className="sr-only">Developer comments</label>
                    <textarea id="dev-retest-note" rows={2} className="input" placeholder="Enter your comments for the tester (what was fixed or checked)…"
                      value={devNote} onChange={(e) => setDevNote(e.target.value)} maxLength={10000} />
                  </>
                )}
                <Button type="submit" icon={Send} loading={sendingRetest} disabled={devChoice !== "Fixed" && !devNote.trim()}>Send to tester</Button>
              </form>
            </Section>
          )}
          <Section title="Defect summary">
            <Prose text={d.summary} />
          </Section>
          <Section title="Defect description">
            <Prose text={d.description} />
          </Section>

          <Section title="Testing information">
            <div className="space-y-4">
              <dl className="grid gap-4 sm:grid-cols-2">
                <Info label="Environment">{d.environment}</Info>
                <Info label="Application URL">{d.application_url && <a href={d.application_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all text-brand-600 hover:underline">{d.application_url}<ExternalLink className="h-3 w-3 shrink-0" /></a>}</Info>
              </dl>
              <div>
                <h3 className="mb-2 text-xs text-muted">Screenshots ({d.attachments.length})</h3>
                <AttachmentGallery attachments={d.attachments}
                  canDelete={(a) => p.can_delete || a.uploaded_by_id === user.id}
                  onDelete={(a) => setDialog({ kind: "attachment", a })} />
                {p.can_upload && (
                  <div className="mt-4">
                    <ScreenshotPicker files={newFiles} onChange={setNewFiles} onError={toast.error} compact />
                    {newFiles.length > 0 && <Button className="mt-3" loading={uploading} onClick={upload}>Upload {newFiles.length} screenshot{newFiles.length > 1 ? "s" : ""}</Button>}
                  </div>
                )}
              </div>
            </div>
          </Section>

          <Section title={`Comments (${d.comments.length})`}>
            {d.comments.length === 0 && <p className="mb-4 text-sm text-muted">No comments yet.</p>}
            <ul className="mb-5 space-y-4">
              {d.comments.map((c) => (
                <li key={c.id} className="flex gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">{initials(c.author.full_name)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm"><span className="font-medium">{c.author.full_name}</span> <span className="text-xs text-muted" title={fmtDateTime(c.created_at)}>· {fmtDateTime(c.created_at)}</span></p>
                      {p.can_delete_comments && (
                        <button onClick={() => setDialog({ kind: "comment", c })} className="rounded p-1 text-muted hover:bg-danger-50 hover:text-danger-600" aria-label="Delete comment" title="Delete comment">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{c.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            {p.can_comment && (
              <form onSubmit={postComment} className="space-y-2">
                <label htmlFor="new-comment" className="sr-only">Add a comment</label>
                <textarea id="new-comment" rows={3} className="input" placeholder="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={10000} />
                <Button type="submit" icon={Send} loading={posting} disabled={!comment.trim()}>Add comment</Button>
              </form>
            )}
          </Section>
        </div>

        {d.retests.length > 0 && (
          <aside className="space-y-6">
            <Section title="Retest results">
              <ul className="space-y-3">
                {d.retests.map((r) => {
                  const tone = r.result === "PASS" ? ["text-success-600", "Closed"] : r.result === "ACCEPT" ? ["text-brand-700", "Accepted"] : ["text-danger-600", "Moved to Open"];
                  return (
                    <li key={r.id} className="text-sm">
                      <p className={`font-medium ${tone[0]}`}>{tone[1]} · {r.tester.full_name}</p>
                      <p className="text-xs text-muted">{fmtDateTime(r.created_at)}</p>
                      <p className="mt-1 whitespace-pre-wrap">{r.comments}</p>
                    </li>
                  );
                })}
              </ul>
            </Section>
          </aside>
        )}
      </div>

      {dialog?.kind === "transition" && (
        <ConfirmDialog
          title={dialog.t.code === "READY_FOR_RETEST" ? `Close ${d.defect_code} for retest?` : `Move ${d.defect_code} to ${dialog.t.name}?`}
          confirmLabel={dialog.t.code === "READY_FOR_RETEST" ? "Close & send to retest" : `Move to ${dialog.t.name}`}
          commentLabel={dialog.t.code === "READY_FOR_RETEST" ? "What was fixed?" : "Comment"} commentRequired={dialog.t.requires_comment}
          onClose={() => setDialog(null)}
          onConfirm={async (c) => {
            setData(await defectService.transition(d.id, dialog.t.to_status_id, c));
            toast.success(dialog.t.code === "READY_FOR_RETEST" ? `${d.defect_code} closed and sent for retest.` : `${d.defect_code} is now ${dialog.t.name}.`);
            navigate(`/projects/${d.project.id}`);
          }} />
      )}
      {dialog?.kind === "retest" && (() => {
        const meta = RETEST_META[dialog.result];
        return (
          <ConfirmDialog title={`${meta.title} · ${d.defect_code}`}
            variant={meta.variant} confirmLabel={meta.confirm}
            message={meta.message} commentLabel={meta.commentLabel} commentRequired
            onClose={() => setDialog(null)}
            onConfirm={async (c) => {
              setData(await defectService.retest(d.id, dialog.result, c));
              toast.success(`${d.defect_code} ${meta.toast}.`);
              navigate(`/projects/${d.project.id}`);
            }} />
        );
      })()}
      {dialog?.kind === "delete" && (
        <ConfirmDialog title={`Delete ${d.defect_code}?`} variant="danger" confirmLabel="Delete defect"
          message={DELETE_DEFECT_MESSAGE} onClose={() => setDialog(null)}
          onConfirm={async () => { await defectService.remove(d.id); toast.success(`${d.defect_code} deleted.`); navigate("/defects"); }} />
      )}
      {dialog?.kind === "comment" && (
        <ConfirmDialog title="Delete this comment?" variant="danger" confirmLabel="Delete comment"
          message={`Comment by ${dialog.c.author.full_name}. It's hidden from the defect but kept for audit, and the deletion is recorded in Activity History.`}
          onClose={() => setDialog(null)}
          onConfirm={async () => { await defectService.removeComment(dialog.c.id); await reload({ quiet: true }); toast.success("Comment deleted."); }} />
      )}
      {dialog?.kind === "attachment" && (
        <ConfirmDialog title="Remove screenshot?" variant="danger" confirmLabel="Remove" message={`${dialog.a.file_name} will be hidden from this defect. The removal is recorded in Activity History.`} onClose={() => setDialog(null)}
          onConfirm={async () => { await defectService.removeAttachment(dialog.a.id); await reload({ quiet: true }); toast.success("Screenshot removed."); }} />
      )}
    </>
  );
}
