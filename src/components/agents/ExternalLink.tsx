import type { AnchorHTMLAttributes, MouseEvent } from "react";
import type { ExtraProps } from "react-markdown";
import { openExternal } from "../../lib/openExternal";
import { getLabels, notify } from "../../lib/notify";

/** What the shell plugin's default `open` scope accepts; anything else is not opened. */
export function isExternalUrl(href: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(href.trim());
}

/** Opens a link an agent wrote: http(s) and mailto in the browser or mail app, nothing else. */
export function followLink(href: string): void {
  if (!isExternalUrl(href)) return;
  openExternal(href.trim()).catch((err) => notify.error(getLabels().failed_to_open_url, err));
}

/**
 * The `a` of text the app does not control (agent replies). The link never
 * navigates the webview: http(s) and mailto go to the system browser or mail
 * app, every other href (relative, file:, custom schemes) does nothing.
 * src-tauri's navigation guard backs this up for anything that slips past.
 */
export function ExternalLink({ href, children, node: _node, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & ExtraProps) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (href) followLink(href);
  };
  return (
    <a
      {...rest}
      href={href}
      rel="noreferrer"
      onClick={onClick}
      // A middle click would ask the webview for a new window.
      onAuxClick={(e) => e.preventDefault()}
    >
      {children}
    </a>
  );
}
