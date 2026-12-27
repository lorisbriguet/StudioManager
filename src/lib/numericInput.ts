/**
 * The number typed in a field that refuses negatives: a negative reads as 0,
 * an empty field as null. It also rewrites the field when it shows "-5" or
 * "01" (the 0 left by a refused minus): React sees the same number as its
 * state and leaves that text alone.
 */
export function readNonNegative(input: HTMLInputElement): number | null {
  const raw = input.value;
  if (raw === "") return null;
  const value = Math.max(0, Number(raw));
  if (raw.startsWith("-") || /^0\d/.test(raw)) input.value = String(value);
  return value;
}
