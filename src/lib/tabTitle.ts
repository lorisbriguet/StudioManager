import type { UIKey } from "../i18n/ui";

const SECTIONS: Record<string, UIKey> = {
  "": "dashboard",
  clients: "clients",
  projects: "projects",
  tasks: "tasks",
  calendar: "calendar",
  wiki: "wiki",
  agents: "agents",
  network: "network",
  resources: "resources",
  upkeep: "upkeep",
  invoices: "invoices",
  quotes: "quotes",
  expenses: "expenses",
  income: "income",
  finances: "finances",
  notifications: "notifications",
  settings: "settings",
  profile: "profile",
};

const PAGES: Record<string, UIKey> = {
  "/invoices/new": "new_invoice",
  "/quotes/new": "new_quote",
};

/** A tab's title: the record's name when its page gave one, else the page's title in the app's language. */
export function tabTitle(tab: { path: string; label: string }, t: Record<UIKey, string>): string {
  if (tab.label) return tab.label;
  const section = tab.path.split("/")[1] ?? "";
  const key = PAGES[tab.path] ?? SECTIONS[section];
  return key ? t[key] : section;
}

/** Labels saved before 3.6.0 were route names in English ("upkeep #machines", "Invoices (new)"). */
export function isRouteLabel(path: string, label: string): boolean {
  const section = path.split("/")[1] || "dashboard";
  return label.replace(/ (#.*|\(new\))$/, "").toLowerCase() === section;
}
