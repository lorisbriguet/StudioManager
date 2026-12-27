import { useT } from "../../i18n/useT";
import { errorDetails } from "../../lib/notify";
import { Button, Callout } from "../ui";

/**
 * A failure shown in place, beside what failed (a toast goes through
 * `notify.error`): the translated message, and the raw error only behind
 * "Copy details". Log the cause with `logError` where it is caught.
 *
 *   <ErrorCallout message={t.routines_link_failed} cause={err} />
 */
export function ErrorCallout({ message, cause, className }: { message: string; cause?: unknown; className?: string }) {
  const t = useT();
  return (
    <Callout
      tone="danger"
      className={className}
      action={
        cause !== undefined && (
          <Button variant="link" onClick={() => void navigator.clipboard?.writeText(errorDetails(cause)).catch(() => {})}>
            {t.copy_details}
          </Button>
        )
      }
    >
      {message}
    </Callout>
  );
}
