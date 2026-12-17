export function isScheduledPublication(publishAt?: string | null, now = Date.now()): boolean {
  return publishAt != null && Date.parse(publishAt) > now;
}

export function isValidPublicationTime(value: unknown, now = Date.now()): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || !isScheduledPublication(value, now)) return false;
  // Only accept the unambiguous UTC format sent by the date picker.
  return new Date(value).toISOString() === value;
}

export function toLocalPublicationInput(publishAt?: string | null): string {
  if (!publishAt) return "";
  const date = new Date(publishAt);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function parseLocalPublicationInput(value: string): string | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const iso = date.toISOString();
  // A local time skipped by a DST transition must not silently move forward.
  return toLocalPublicationInput(iso) === value ? iso : null;
}

export function formatPublicationTime(publishAt: string): string {
  return new Date(publishAt).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}
