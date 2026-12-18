import { ArchiveRestore, ArrowRightLeft, Check, CheckCircle2, CircleDot, Flag, FolderX, ImagePlus, ImageMinus, MessageSquare, MessageSquareX, Pencil, PlusCircle, Trash2, UserCog, XCircle } from "lucide-react";

export const ACTIONS = {
  CREATED: { label: "New defect", icon: PlusCircle, badge: "bg-brand-50 text-brand-700" },
  FIELD_UPDATED: { label: "Edited field", icon: Pencil, badge: "bg-canvas text-ink" },
  PRIORITY_CHANGED: { label: "Priority changed", icon: Flag, badge: "bg-warning-50 text-warning-600" },
  ASSIGNMENT_CHANGED: { label: "Assigned", icon: UserCog, badge: "bg-canvas text-ink" },
  STATUS_CHANGED: { label: "Status changed", icon: ArrowRightLeft, badge: "bg-brand-50 text-brand-700" },
  RETEST_PASSED: { label: "Closed", icon: CheckCircle2, badge: "bg-success-50 text-success-600" },
  RETEST_ACCEPTED: { label: "Accepted", icon: Check, badge: "bg-brand-50 text-brand-700" },
  RETEST_FAILED: { label: "Reopened", icon: XCircle, badge: "bg-danger-50 text-danger-600" },
  COMMENTED: { label: "Comment", icon: MessageSquare, badge: "bg-canvas text-ink" },
  ATTACHMENT_ADDED: { label: "Screenshot added", icon: ImagePlus, badge: "bg-canvas text-ink" },
  ATTACHMENT_REMOVED: { label: "Screenshot removed", icon: ImageMinus, badge: "bg-canvas text-muted" },
  DELETED: { label: "Deleted", icon: Trash2, badge: "bg-danger-50 text-danger-600" },
  RESTORED: { label: "Restored", icon: ArchiveRestore, badge: "bg-success-50 text-success-600" },
  COMMENT_DELETED: { label: "Comment deleted", icon: MessageSquareX, badge: "bg-danger-50 text-danger-600" },
  PROJECT_DELETED: { label: "Project deleted", icon: FolderX, badge: "bg-danger-50 text-danger-600" },
  PROJECT_RESTORED: { label: "Project restored", icon: ArchiveRestore, badge: "bg-success-50 text-success-600" },
};

const clip = (s, n = 120) => (s && s.length > n ? `${s.slice(0, n)}…` : s);

/** Concise action phrase (without actor name) for scannable activity rows. */
export function describeAction(h) {
  switch (h.action) {
    case "CREATED": return "Logged this defect";
    case "STATUS_CHANGED": return h.old_value && h.new_value ? "Changed status" : <>Changed status to <b>{h.new_value}</b></>;
    case "RETEST_PASSED": return "Verified and closed the defect";
    case "RETEST_ACCEPTED": return "Accepted the developer response";
    case "RETEST_FAILED": return h.old_value && h.new_value ? "Failed the retest" : <>Failed the retest and moved back to <b>Open</b></>;
    case "PRIORITY_CHANGED": return h.old_value && h.new_value ? "Changed priority" : <>Changed priority to <b>{h.new_value}</b></>;
    case "ASSIGNMENT_CHANGED":
      return h.new_value
        ? <>Assigned {h.field_name?.toLowerCase()} to <b>{h.new_value}</b>{h.old_value && <span className="text-muted"> (previously {h.old_value})</span>}</>
        : <>Unassigned {h.old_value} ({h.field_name?.toLowerCase()})</>;
    case "FIELD_UPDATED": return <>Updated <b>{h.field_name}</b>{h.new_value && h.field_name !== "Description" && h.field_name !== "Steps to reproduce" && <> to “{clip(h.new_value, 80)}”</>}</>;
    case "COMMENTED": return "Added a comment";
    case "ATTACHMENT_ADDED": return <>Uploaded screenshot <b>{h.new_value}</b></>;
    case "ATTACHMENT_REMOVED": return <>Removed screenshot <b>{h.old_value}</b></>;
    case "DELETED": return "Deleted this defect";
    case "RESTORED": return "Restored this defect";
    case "COMMENT_DELETED": return "Deleted a comment";
    case "PROJECT_DELETED": return "Deleted this project";
    case "PROJECT_RESTORED": return "Restored this project";
    default: return h.action.toLowerCase();
  }
}

/** One readable sentence per history row. */
export function describe(h) {
  const who = h.actor?.full_name || "System";
  return <><b>{who}</b> · {describeAction(h)}</>;
}

export const RETEST_META = {
  FAIL: { button: "Reopen", title: "Reopen defect", variant: "danger", confirm: "Reopen", message: "The defect will be reopened and the developer will be notified with your comments and evidence.", commentLabel: "What still fails?", toast: "reopened" },
  ACCEPT: { button: "Accept", title: "Accept developer response", variant: "primary", confirm: "Move to Accepted", message: "The developer's explanation is accepted and the defect moves to Accepted.", commentLabel: "Acceptance comments", toast: "moved to Accepted" },
  PASS: { button: "Closed", title: "Close defect", variant: "primary", confirm: "Close defect", message: "The fix is verified and the defect will be closed.", commentLabel: "Verification comments", toast: "closed" },
};

export function HistoryIcon({ action }) {
  const Icon = ACTIONS[action]?.icon || CircleDot;
  const tone = ["RETEST_FAILED", "DELETED", "PROJECT_DELETED", "COMMENT_DELETED"].includes(action) ? "text-danger-600" : action === "RETEST_PASSED" ? "text-success-600" : "text-muted";
  return <Icon className={`h-4 w-4 ${tone}`} />;
}

const EDIT_ACTIONS = ["FIELD_UPDATED", "PRIORITY_CHANGED", "ASSIGNMENT_CHANGED", "ATTACHMENT_ADDED", "ATTACHMENT_REMOVED"];

/** Returns the most recent edit entry from a defect's history list. */
export function findLastEdit(history) {
  return [...(history || [])].reverse().find((h) => EDIT_ACTIONS.includes(h.action));
}
