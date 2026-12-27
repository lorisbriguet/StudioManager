import { equipmentOrgId } from "..";
import { useOrgStore } from "../../stores/org-store";

/**
 * True while this organisation uses another one's machines (prefs.equipmentFrom).
 * Borrowers skip connection syncs and their own connections do not apply to the
 * lender's machines, so screens show the lender's state and hide what would change it.
 */
export function useBorrowedEquipment(): boolean {
  return useEquipmentLender() !== null;
}

/** Name of the organisation whose machines this one uses, or null when it has its own. */
export function useEquipmentLender(): string | null {
  // Subscribe to the pref so the screen follows a change; equipmentOrgId() applies the full rule.
  useOrgStore((s) => s.activePrefs()?.equipmentFrom ?? "");
  const organisations = useOrgStore((s) => s.organisations);
  const lender = equipmentOrgId();
  return organisations.find((o) => o.id === lender)?.name ?? null;
}
