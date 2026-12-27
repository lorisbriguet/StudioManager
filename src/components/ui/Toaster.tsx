import { Toaster as SonnerToaster, useSonner } from "sonner";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAppStore } from "../../stores/app-store";
import { useT } from "../../i18n/useT";
import { Spinner } from "./Spinner";
import { STAYS_LIVE } from "./inertBehind";
import { SURFACE } from "./tokens";

/**
 * The app's one toast host, mounted once in App. Toasts are shown with
 * `notify` (src/lib/notify.ts), never with sonner directly.
 *
 * A SURFACE card (surface fill, header border, rounded-xl, menu shadow),
 * 14px text, a coloured dot for the kind (spinner while loading), and the
 * action (Undo, Details) as an accent link on the right. The region is
 * named in the app's language (sonner appends its "alt+T" hotkey). That
 * region is polite for every kind (sonner has no per-toast option), so an
 * error is also put in ErrorAnnouncer, which interrupts.
 *
 * On <body>, outside the page: a dialog makes the page inert, and a toast must
 * still be read out and clicked over it.
 */
export function Toaster() {
  const dark = useAppStore((s) => s.darkMode);
  const t = useT();
  return createPortal(
    <div {...{ [STAYS_LIVE]: "" }}>
      <ErrorAnnouncer />
      <SonnerToaster
        position="bottom-right"
        theme={dark ? "dark" : "light"}
        gap={8}
        containerAriaLabel={t.toast_region_label}
        icons={{
          success: <span className="dot bg-success" />,
          info: <span className="dot bg-accent" />,
          warning: <span className="dot bg-warning" />,
          error: <span className="dot bg-danger" />,
          loading: <Spinner size={14} />,
        }}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast: `${SURFACE} shadow-menu flex items-center gap-2.5 w-[var(--width)] px-3.5 py-2.5 text-sm text-[var(--color-text)]`,
            icon: "flex items-center justify-center shrink-0 w-3.5 h-3.5",
            content: "flex-1 min-w-0",
            title: "leading-5",
            description: "text-xs text-muted leading-4 mt-0.5",
            actionButton: "relative hit-area shrink-0 text-sm font-medium text-accent-text hover:underline cursor-pointer",
            cancelButton: "relative hit-area shrink-0 text-sm text-muted hover:text-[var(--color-text)] cursor-pointer",
          },
        }}
      />
    </div>,
    document.body
  );
}

/** The newest error toast, read out at once: a failure must not wait its turn behind other news. */
function ErrorAnnouncer() {
  const { toasts } = useSonner();
  const error = toasts.find((x) => x.type === "error");
  return (
    <div role="alert" className="sr-only">
      {error && <span key={error.id}>{error.title as ReactNode}</span>}
    </div>
  );
}
