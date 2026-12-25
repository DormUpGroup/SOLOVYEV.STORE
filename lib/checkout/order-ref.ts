/** Accepts "SS-ABC1234567", "ss abc1234567" or just the 10-character body. */
export function normalizeOrderRef(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const compact = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = compact.startsWith("SS") ? compact.slice(2) : compact;
  return /^[A-F0-9]{10}$/.test(body) ? `SS-${body}` : null;
}
