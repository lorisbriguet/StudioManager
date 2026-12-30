import { confirm } from "./confirm";
import { getLabels } from "./notify";
import { isDraftDocument } from "./draftDocument";

export type DraftExportChoice = "cancel" | "draft" | "sent";

/**
 * The one warning before exporting a draft invoice or quote (download, email,
 * preview page): Cancel · Export as draft · Mark as sent & export.
 * The caller marks the document sent when the answer is "sent".
 */
export async function confirmDraftExport(): Promise<DraftExportChoice> {
  const t = getLabels();
  const answer = await confirm({
    title: t.export_draft_title,
    message: t.export_draft_warning,
    confirmLabel: t.mark_sent_and_export,
    extra: { label: t.export_as_draft, value: "draft" },
  });
  return answer === true ? "sent" : answer === "draft" ? "draft" : "cancel";
}

/**
 * For the list pages' download and email actions: true when the export may
 * go ahead. A draft (see isDraftDocument) asks first; "Mark as sent & export"
 * runs `markSent` (the document gets its real reference) before resolving;
 * `markSent` resolves to false when the user cancelled the send there.
 * The generator then reads the document fresh from the database.
 */
export async function settleDraftBeforeExport(
  doc: { reference: string; status?: string | null },
  markSent: () => Promise<unknown>
): Promise<boolean> {
  if (!isDraftDocument(doc)) return true;
  const choice = await confirmDraftExport();
  if (choice === "cancel") return false;
  if (choice === "sent") {
    try {
      if ((await markSent()) === false) return false;
    } catch {
      return false; // the mutation's onError reported it
    }
  }
  return true;
}
