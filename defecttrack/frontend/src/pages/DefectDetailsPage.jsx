import { Check, CheckCircle2, Download, ExternalLink, FileText, Paperclip, Pencil, Reply, Send, Trash2, X, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AttachmentGallery, AuthImage, ScreenshotPicker } from "../components/defects/Screenshots";
import { DELETE_DEFECT_MESSAGE } from "../components/defects/DefectTable";
import { RETEST_META, findLastEdit } from "../components/defects/historyText";
import { PriorityBadge, StatusBadge } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Modal, { ConfirmDialog } from "../components/ui/Modal";
import { BackButton } from "../components/ui/PageHeader";
import { ErrorBanner, Spinner } from "../components/ui/States";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useAsync } from "../hooks/useAsync";
import { downloadFile } from "../services/api";
import { defectService, userService } from "../services/dataService";
import { fmtBytes, fmtDateTime, initials } from "../utils/format";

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

function renderCommentBody(text, team) {
  if (!text) return null;
  const names = [...new Set(team.map((u) => u.full_name).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!names.length) return text;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(@(?:${escaped.join("|")}))`, "gi");
  return text.split(re).map((part, i) =>
    part.startsWith("@") && names.some((n) => `@${n}`.toLowerCase() === part.toLowerCase())
      ? <span key={i} className="rounded bg-brand-50 px-1 py-0.5 font-medium text-brand-700">{part}</span>
      : part
  );
}

export default function DefectDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { data: d, loading, error, setData, reload } = useAsync(() => defectService.get(id), [id]);
  const teamReq = useAsync(() => userService.options(), []);
  const team = teamReq.data || [];
  useEffect(() => {
    if (d?.id) window.dispatchEvent(new Event("defecttrack:changed"));
  }, [d?.id]);
  const [dialog, setDialog] = useState(null);
  useEffect(() => {
    if (!d?.id) return;
    const refreshLive = () => {
      if (document.visibilityState === "visible" && !dialog) reload({ quiet: true });
    };
    const timer = setInterval(refreshLive, 4000);
    window.addEventListener("focus", refreshLive);
    document.addEventListener("visibilitychange", refreshLive);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refreshLive);
      document.removeEventListener("visibilitychange", refreshLive);
    };
  }, [d?.id, dialog, reload]);
  const [comment, setComment] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [mentionIds, setMentionIds] = useState([]);
  const [mentionMatch, setMentionMatch] = useState(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const commentRef = useRef(null);
  const fileInputRef = useRef(null);
  const [discussionFiles, setDiscussionFiles] = useState([]);
  const [previewImage, setPreviewImage] = useState(null);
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
  const mentionCandidates = mentionMatch
    ? team.filter((u) => u.id !== user.id && `${u.full_name} ${u.email || ""}`.toLowerCase().includes(mentionMatch.query.toLowerCase())).slice(0, 6)
    : [];

  const updateMentionState = (val, pos) => {
    const before = val.slice(0, pos ?? val.length);
    const m = before.match(/(^|\s)@([^\s@]*)$/);
    if (m) {
      setMentionMatch({ start: before.length - m[2].length - 1, end: before.length, query: m[2] });
      setMentionIdx(0);
    } else {
      setMentionMatch(null);
    }
  };

  const insertMention = (member) => {
    if (!mentionMatch) return;
    const inserted = `@${member.full_name} `;
    const next = comment.slice(0, mentionMatch.start) + inserted + comment.slice(mentionMatch.end);
    const nextCursor = mentionMatch.start + inserted.length;
    setComment(next);
    setMentionIds((ids) => (ids.includes(member.id) ? ids : [...ids, member.id]));
    setMentionMatch(null);
    requestAnimationFrame(() => {
      commentRef.current?.focus();
      commentRef.current?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const startReply = (c) => {
    setReplyTo(c);
    requestAnimationFrame(() => commentRef.current?.focus());
  };

  const addDiscussionFiles = (list) => {
    const blocked = /\.(exe|bat|cmd|sh|msi|ps1|vbs|scr|com)$/i;
    const next = [...discussionFiles];
    for (const f of list) {
      if (next.length >= 10) { toast.error("You can attach up to 10 files per message."); break; }
      if (blocked.test(f.name || "")) { toast.error(`${f.name}: executable files are not allowed.`); continue; }
      if (f.size > 10 * 1048576) { toast.error(`${f.name} is larger than 10 MB.`); continue; }
      const name = f.name && f.name !== "image.png" ? f.name : `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`;
      next.push(new File([f], name, { type: f.type || "application/octet-stream" }));
    }
    setDiscussionFiles(next);
  };

  const postComment = async (e) => {
    e?.preventDefault();
    if (!comment.trim() && discussionFiles.length === 0) return;
    setPosting(true);
    try {
      const activeMentionIds = mentionIds.filter((uid) => {
        const m = team.find((u) => u.id === uid);
        return m && comment.toLowerCase().includes(`@${m.full_name.toLowerCase()}`);
      });
      if (discussionFiles.length > 0) {
        await defectService.commentWithFiles(d.id, {
          body: comment.trim(),
          parent_id: replyTo?.id ?? null,
          mention_ids: activeMentionIds,
          files: discussionFiles,
        });
      } else {
        await defectService.comment(d.id, comment.trim(), {
          parent_id: replyTo?.id ?? null,
          mention_ids: activeMentionIds,
        });
      }
      setComment("");
      setDiscussionFiles([]);
      setReplyTo(null);
      setMentionIds([]);
      setMentionMatch(null);
      await reload({ quiet: true });
      window.dispatchEvent(new Event("defecttrack:changed"));
      toast.success(replyTo ? "Reply sent." : "Message sent.");
    }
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
            {d.release && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-xs font-medium text-muted">Release:</span>
                <span className="rounded-full border border-line bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink">{d.release}</span>
              </span>
            )}
            {d.testing_phase && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-xs font-medium text-muted">Phase:</span>
                <span className="rounded-full border border-line bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink">{d.testing_phase}</span>
              </span>
            )}
            {d.rca && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-xs font-medium text-muted">RCA:</span>
                <span className="rounded-full border border-line bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink">{d.rca}</span>
              </span>
            )}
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
            <Button variant="danger" icon={XCircle} onClick={() => setDialog({ kind: "retest", result: "FAIL" })}>Reopen</Button>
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

          <Section title={`Discussion (${d.comments.length})`} action={<span className="inline-flex items-center gap-1.5 text-xs text-success-600"><span className="h-1.5 w-1.5 rounded-full bg-success-600" />Live</span>}>
            {d.comments.length === 0 && <p className="mb-4 text-sm text-muted">No messages yet. Type <span className="font-medium text-ink">@</span> to tag someone or attach screenshots/files to start a discussion.</p>}
            {(() => {
              const byId = new Map(d.comments.map((c) => [c.id, c]));
              const repliesByParent = new Map();
              const roots = [];
              d.comments.forEach((c) => {
                if (c.parent_id && byId.has(c.parent_id)) {
                  const arr = repliesByParent.get(c.parent_id) || [];
                  arr.push(c);
                  repliesByParent.set(c.parent_id, arr);
                } else {
                  roots.push(c);
                }
              });
              const renderItem = (c, isReply = false) => {
                const mine = c.author.id === user.id;
                const replies = repliesByParent.get(c.id) || [];
                const cardClass = isReply
                  ? `w-fit max-w-[90%] rounded-xl border px-3 py-2.5 ${
                      mine
                        ? "ml-auto rounded-tr-sm border-brand-200 bg-brand-50/70"
                        : "mr-auto rounded-tl-sm border-line bg-white"
                    }`
                  : `w-fit max-w-[75%] rounded-2xl border p-3.5 ${
                      mine
                        ? "ml-auto rounded-tr-sm border-brand-200 bg-brand-50/60"
                        : "mr-auto rounded-tl-sm border-line bg-canvas/40"
                    }`;
                return (
                  <li key={c.id} className={cardClass}>
                    <div className="flex gap-3">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${mine ? "bg-brand-600 text-white" : "bg-navy-900 text-white"}`}>
                        {initials(c.author.full_name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm">
                            <span className="font-medium">{c.author.full_name}</span>
                            {mine && <span className="ml-1.5 rounded bg-brand-100/80 px-1.5 py-0.5 text-[11px] font-medium text-brand-700">You</span>}
                            <span className="ml-1.5 text-xs text-muted" title={fmtDateTime(c.created_at)}>· {fmtDateTime(c.created_at)}</span>
                          </p>
                          <div className="flex items-center gap-1">
                            {p.can_comment && (
                              <button
                                type="button"
                                onClick={() => startReply(c)}
                                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium text-muted hover:bg-canvas hover:text-brand-600"
                                title={`Reply to ${c.author.full_name}`}
                              >
                                <Reply className="h-3.5 w-3.5" />
                                Reply
                              </button>
                            )}
                            {p.can_delete_comments && (
                              <button onClick={() => setDialog({ kind: "comment", c })} className="rounded p-1 text-muted hover:bg-danger-50 hover:text-danger-600" aria-label="Delete comment" title="Delete comment">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        {c.body && <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{renderCommentBody(c.body, team)}</p>}
                        {c.attachments?.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {c.attachments.map((a) =>
                              a.content_type?.startsWith("image/") ? (
                                <button
                                  key={a.id}
                                  type="button"
                                  onClick={() => setPreviewImage(a)}
                                  className="group overflow-hidden rounded-lg border border-line bg-white text-left shadow-sm hover:border-brand-400"
                                  title={`Preview ${a.file_name}`}
                                >
                                  <AuthImage attachmentId={a.id} alt={a.file_name} className="h-28 w-40 object-cover" />
                                  <span className="block max-w-[10rem] truncate px-2 py-1 text-[11px] text-muted">{a.file_name}</span>
                                </button>
                              ) : (
                                <button
                                  key={a.id}
                                  type="button"
                                  onClick={() => downloadFile(`/api/attachments/${a.id}?download=1`, a.file_name).catch((err) => toast.error(err.message))}
                                  className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs text-ink shadow-sm hover:border-brand-400 hover:bg-canvas"
                                  title={`Download ${a.file_name}`}
                                >
                                  <FileText className="h-4 w-4 shrink-0 text-brand-600" />
                                  <span className="max-w-[12rem] truncate font-medium">{a.file_name}</span>
                                  <span className="text-[11px] text-muted">{fmtBytes(a.size_bytes)}</span>
                                  <Download className="h-3.5 w-3.5 shrink-0 text-muted" />
                                </button>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    {replies.length > 0 && (
                      <ul className="mt-3 flex flex-col gap-2 border-t border-line/70 pt-2.5">
                        {replies.map((r) => renderItem(r, true))}
                      </ul>
                    )}
                  </li>
                );
              };
              return <ul className="mb-5 flex flex-col gap-3">{roots.map((c) => renderItem(c, false))}</ul>;
            })()}
            {p.can_comment && (
              <form
                data-discussion-form="true"
                onSubmit={postComment}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  if (e.dataTransfer?.files?.length) {
                    e.preventDefault();
                    addDiscussionFiles([...e.dataTransfer.files]);
                  }
                }}
                className="relative space-y-2"
              >
                {replyTo && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-1.5 text-xs">
                    <span className="min-w-0 truncate text-ink">
                      Replying to <span className="font-semibold">{replyTo.author.full_name}</span>: <span className="text-muted">{replyTo.body}</span>
                    </span>
                    <button type="button" onClick={() => setReplyTo(null)} className="shrink-0 rounded p-0.5 text-muted hover:bg-white hover:text-ink" aria-label="Cancel reply">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {mentionMatch && mentionCandidates.length > 0 && (
                  <div className="absolute bottom-full left-0 z-30 mb-1.5 w-72 max-w-full overflow-hidden rounded-xl border border-line bg-white shadow-lg">
                    <p className="border-b border-line bg-canvas px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Tag team member</p>
                    <ul className="max-h-48 overflow-y-auto py-1">
                      {mentionCandidates.map((m, idx) => (
                        <li key={m.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => { e.preventDefault(); insertMention(m); }}
                            className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm ${idx === mentionIdx ? "bg-brand-50 text-brand-700" : "hover:bg-canvas"}`}
                          >
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-[10px] font-semibold text-white">{initials(m.full_name)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{m.full_name}</span>
                              {m.email && <span className="block truncate text-xs text-muted">{m.email}</span>}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <label htmlFor="new-comment" className="sr-only">Add to discussion</label>
                <textarea
                  ref={commentRef}
                  id="new-comment"
                  rows={3}
                  className="input"
                  placeholder={replyTo ? `Reply to ${replyTo.author.full_name}… (type @ to tag someone)` : "Write a message… (type @ to tag someone, or paste/attach screenshots & files)"}
                  value={comment}
                  onChange={(e) => { setComment(e.target.value); updateMentionState(e.target.value, e.target.selectionStart); }}
                  onClick={(e) => updateMentionState(e.target.value, e.target.selectionStart)}
                  onPaste={(e) => {
                    const files = [...(e.clipboardData?.items || [])]
                      .filter((i) => i.kind === "file")
                      .map((i) => i.getAsFile())
                      .filter(Boolean);
                    if (files.length) {
                      e.preventDefault();
                      addDiscussionFiles(files);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (mentionMatch && mentionCandidates.length > 0) {
                      if (e.key === "ArrowDown") { e.preventDefault(); setMentionIdx((i) => (i + 1) % mentionCandidates.length); return; }
                      if (e.key === "ArrowUp") { e.preventDefault(); setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length); return; }
                      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(mentionCandidates[mentionIdx] || mentionCandidates[0]); return; }
                      if (e.key === "Escape") { e.preventDefault(); setMentionMatch(null); return; }
                    }
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && (comment.trim() || discussionFiles.length > 0)) {
                      e.preventDefault();
                      postComment();
                    }
                  }}
                  maxLength={10000}
                />
                {discussionFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2 rounded-lg border border-line bg-canvas/50 p-2">
                    {discussionFiles.map((f, idx) => (
                      <div key={idx} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2 py-1 text-xs">
                        <Paperclip className="h-3.5 w-3.5 text-brand-600" />
                        <span className="max-w-[12rem] truncate font-medium">{f.name}</span>
                        <span className="text-[11px] text-muted">{fmtBytes(f.size)}</span>
                        <button
                          type="button"
                          onClick={() => setDiscussionFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded p-0.5 text-muted hover:bg-danger-50 hover:text-danger-600"
                          aria-label={`Remove ${f.name}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files?.length) addDiscussionFiles([...e.target.files]);
                    e.target.value = "";
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Button type="submit" icon={Send} loading={posting} disabled={!comment.trim() && discussionFiles.length === 0}>{replyTo ? "Send reply" : "Send"}</Button>
                    <Button type="button" variant="secondary" icon={Paperclip} onClick={() => fileInputRef.current?.click()}>
                      Attach
                    </Button>
                  </div>
                  <span className="text-xs text-muted">Type @ to tag · Ctrl+V to paste screenshot · Ctrl+Enter to send</span>
                </div>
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
            message={meta.message} commentLabel={meta.commentLabel} commentRequired allowFiles
            onClose={() => setDialog(null)}
            onConfirm={async (c, files) => {
              const updated = files?.length
                ? await defectService.retestWithFiles(d.id, dialog.result, c, files)
                : await defectService.retest(d.id, dialog.result, c);
              setData(updated);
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
      {previewImage && (
        <Modal
          title={previewImage.file_name}
          onClose={() => setPreviewImage(null)}
          footer={
            <>
              <Button variant="secondary" icon={Download} onClick={() => downloadFile(`/api/attachments/${previewImage.id}?download=1`, previewImage.file_name).catch((err) => toast.error(err.message))}>
                Download
              </Button>
              <Button onClick={() => setPreviewImage(null)}>Close</Button>
            </>
          }
        >
          <AuthImage attachmentId={previewImage.id} alt={previewImage.file_name} className="max-h-[70vh] w-full rounded object-contain" />
        </Modal>
      )}
    </>
  );
}
