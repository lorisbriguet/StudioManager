import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openExternal } from "../../lib/openExternal";
import { SettingRow, SettingsCard } from "../ui/Settings";
import { Toggle } from "../ui/Toggle";
import { Button } from "../ui/Button";
import { SectionLabel } from "../ui/SectionLabel";
import { Checkbox } from "../ui/Checkbox";
import { FormActions } from "../ui/Form";
import { EmptyState } from "../ui/EmptyState";
import { ErrorCallout } from "../shared/ErrorCallout";
import { logError } from "../../lib/log";
import { errorDetails, getLabels } from "../../lib/notify";
import { useOrgStore } from "../../stores/org-store";
import { useT } from "../../i18n/useT";

const HELP_URL = "https://github.com/lorisbriguet/StudioManager/blob/main/docs/agent-access.md";

interface AgentAccess {
  enabled: boolean;
  allowMoney: boolean;
  orgs: Record<string, boolean>;
  mcpPath: string;
  claudeDesktopInstalled: boolean;
  claudeCodeCommand: string;
  genericConfig: string;
}
interface LogEntry { at: string; org: string; tool: string; summary: string }
type Settings = Pick<AgentAccess, "enabled" | "allowMoney" | "orgs">;

/** What failed (a plain message) and why (the raw error, for the log and Copy details). */
type Failure = { message: string; cause: unknown };

function formatAt(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

// The first time access is switched on, the active organisation has no entry
// yet: tick it so agents work right away. The others stay closed until
// ticked, and an organisation the owner unticked before stays unticked.
function withActiveOnFirstEnable(orgs: Record<string, boolean>, enabled: boolean, activeId: string): Record<string, boolean> {
  if (!enabled || !activeId || activeId in orgs) return orgs;
  return { ...orgs, [activeId]: true };
}

export function AgentAccessCard() {
  const t = useT();
  const organisations = useOrgStore((s) => s.organisations);
  const activeId = useOrgStore((s) => s.activeId);
  const [info, setInfo] = useState<AgentAccess | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<(Failure & { key: string }) | null>(null);
  const saveSeq = useRef(0);
  const confirmed = useRef<AgentAccess | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [installed, setInstalled] = useState(false);
  const [installError, setInstallError] = useState<Failure | null>(null);
  /** Logs the raw error and gives back what the card shows. */
  const failed = (message: string, cause: unknown): Failure => {
    void logError(message, errorDetails(cause));
    return { message, cause };
  };

  const loadLog = useCallback(() => {
    invoke<LogEntry[]>("recent_agent_changes", { limit: 20 }).then((l) => setLog(l ?? [])).catch(() => {});
  }, []);

  // Re-read when the organisations change: a new one is saved as withheld
  // (false) and must show unticked. Entries the card already holds win, so an
  // optimistic toggle in flight is kept.
  const orgIds = organisations.map((o) => o.id).join(",");
  useEffect(() => {
    invoke<AgentAccess>("get_agent_access")
      .then((i) => {
        confirmed.current = confirmed.current ? { ...i, orgs: { ...i.orgs, ...confirmed.current.orgs } } : i;
        setInfo((prev) => (prev ? { ...prev, orgs: { ...i.orgs, ...prev.orgs } } : i));
      })
      .catch((cause) => {
        const message = getLabels().agent_access_load_failed;
        void logError(message, errorDetails(cause));
        setError({ message, cause });
      });
  }, [orgIds]);

  useEffect(() => {
    loadLog();
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen("db-changed", loadLog).then((fn) => { if (cancelled) fn(); else unlisten = fn; }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); clearTimeout(copiedTimer.current); };
  }, [loadLog]);

  const save = async (next: Settings) => {
    if (!info) return;
    const seq = ++saveSeq.current;
    setInfo({ ...info, ...next });
    setError(null);
    try {
      await invoke("set_agent_access", next);
      if (confirmed.current) confirmed.current = { ...confirmed.current, ...next };
    } catch (e) {
      // Only the latest save may revert; an older failure must not undo a newer one.
      if (seq !== saveSeq.current) return;
      if (confirmed.current) setInfo(confirmed.current);
      setError(failed(t.agent_access_save_failed, e));
    }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(null);
      setCopied(key);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(null), 2000);
    } catch (e) {
      setCopied(null);
      setCopyError({ key, ...failed(t.agent_access_copy_failed, e) });
    }
  };

  const startAdd = async () => {
    setInstalled(false);
    setInstallError(null);
    try {
      setPreview(await invoke<string>("preview_claude_desktop"));
    } catch (e) {
      setInstallError(failed(t.agent_access_install_failed, e));
    }
  };

  const confirmAdd = async () => {
    if (preview === null) return;
    try {
      await invoke("install_claude_desktop", { expected: preview });
      setPreview(null);
      setInstalled(true);
    } catch (e) {
      setPreview(null);
      setInstallError(failed(t.agent_access_install_failed, e));
    }
  };

  const orgName = (id: string) => organisations.find((o) => o.id === id)?.name ?? id;

  return (
    <SettingsCard title={t.agent_access} desc={t.agent_access_desc}>
      <SettingRow label={t.agent_access_enable}>
        <Toggle
          checked={info?.enabled ?? false}
          disabled={!info}
          ariaLabel={t.agent_access_enable}
          onChange={(enabled) => info && void save({ enabled, allowMoney: info.allowMoney, orgs: withActiveOnFirstEnable(info.orgs, enabled, activeId) })}
        />
      </SettingRow>
      {error && <ErrorCallout message={error.message} cause={error.cause} className="my-2" />}

      {info?.enabled && (
        <>
          <div className="py-2.5 border-b border-[var(--color-border-divider)]">
            <div className="text-sm mb-1.5">{t.agent_access_orgs}</div>
            <ul className="space-y-1">
              {organisations.map((o) => (
                <li key={o.id}>
                  <Checkbox
                    label={o.name}
                    checked={info.orgs[o.id] === true}
                    onChange={(e) => void save({ enabled: info.enabled, allowMoney: info.allowMoney, orgs: { ...info.orgs, [o.id]: e.target.checked } })}
                  />
                </li>
              ))}
            </ul>
          </div>

          <SettingRow label={t.agent_access_money}>
            <Toggle
              checked={info.allowMoney}
              ariaLabel={t.agent_access_money}
              onChange={(allowMoney) => void save({ enabled: info.enabled, allowMoney, orgs: info.orgs })}
            />
          </SettingRow>

          <div className="py-2.5 border-b border-[var(--color-border-divider)]">
            <SectionLabel className="mb-1">{t.agent_access_connect}</SectionLabel>
            {info.claudeDesktopInstalled && (
              <SettingRow label={t.agent_access_claude_desktop}>
                <Button variant="secondary" onClick={() => void startAdd()}>{t.agent_access_add}</Button>
              </SettingRow>
            )}
            {preview !== null && (
              <div className="rounded-lg border border-[var(--color-border-divider)] p-3 my-2">
                <p className="text-xs text-muted mb-1">{t.agent_access_preview_hint}</p>
                <pre className="text-xs overflow-auto max-h-48 whitespace-pre-wrap">{preview}</pre>
                <FormActions className="mt-2">
                  <Button variant="secondary" onClick={() => setPreview(null)}>{t.agent_access_cancel}</Button>
                  <Button onClick={() => void confirmAdd()}>{t.agent_access_confirm}</Button>
                </FormActions>
              </div>
            )}
            {installed && <p className="text-xs text-muted py-1">{t.agent_access_installed}</p>}
            {installError && <ErrorCallout message={installError.message} cause={installError.cause} className="my-1" />}
            <SettingRow label={t.agent_access_claude_code}>
              <span className="flex items-center gap-2">
                {copied === "code" && <span className="text-xs text-muted">{t.agent_access_copied}</span>}
                {copyError?.key === "code" && <span role="alert" className="text-xs text-danger-text">{copyError.message}</span>}
                <Button variant="secondary" onClick={() => void copy("code", info.claudeCodeCommand)}>{t.agent_access_copy_command}</Button>
              </span>
            </SettingRow>
            <SettingRow label={t.agent_access_other}>
              <span className="flex items-center gap-2">
                {copied === "config" && <span className="text-xs text-muted">{t.agent_access_copied}</span>}
                {copyError?.key === "config" && <span role="alert" className="text-xs text-danger-text">{copyError.message}</span>}
                <Button variant="secondary" onClick={() => void copy("config", info.genericConfig)}>{t.agent_access_copy_config}</Button>
              </span>
            </SettingRow>
          </div>

          <div className="py-2.5 border-b border-[var(--color-border-divider)]">
            <SectionLabel className="mb-1">{t.agent_access_recent}</SectionLabel>
            {log.length === 0 ? (
              <EmptyState size="sm" message={t.agent_access_none} />
            ) : (
              <ul className="space-y-1">
                {log.map((l, i) => (
                  <li key={`${l.at}-${i}`} className="text-xs flex gap-2">
                    <span className="text-muted shrink-0">{formatAt(l.at)}</span>
                    <span className="text-muted shrink-0">{orgName(l.org)}</span>
                    <span className="min-w-0 truncate">{l.summary}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <div className="py-2.5">
        <Button type="button" variant="link" onClick={() => void openExternal(HELP_URL)}>
          {t.agent_access_help}
        </Button>
      </div>
    </SettingsCard>
  );
}
