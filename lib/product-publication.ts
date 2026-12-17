/** Store publishes on Israel time regardless of the admin browser timezone. */
export const PUBLICATION_TIME_ZONE = "Asia/Jerusalem";
export const PUBLICATION_TIME_ZONE_LABEL = "Israel (Asia/Jerusalem)";

type WallParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

export function isScheduledPublication(publishAt?: string | null, now = Date.now()): boolean {
  return publishAt != null && Date.parse(publishAt) > now;
}

export function isValidPublicationTime(value: unknown, now = Date.now()): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || !isScheduledPublication(value, now)) return false;
  // Only accept the unambiguous UTC format sent by the date picker.
  return new Date(value).toISOString() === value;
}

function wallPartsInZone(date: Date, timeZone = PUBLICATION_TIME_ZONE): WallParts | null {
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const year = read("year");
  const month = read("month");
  const day = read("day");
  const hour = read("hour");
  const minute = read("minute");
  if (![year, month, day, hour, minute].every(Number.isFinite)) return null;
  return { year, month, day, hour, minute };
}

function formatWallParts(parts: WallParts): string {
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}T${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function parseWallInput(value: string): WallParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  // Reject calendar-impossible dates like Feb 31.
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, hour, minute };
}

/** Convert an Israel wall-clock datetime-local value to UTC ISO. */
export function parseLocalPublicationInput(value: string): string | null {
  const wanted = parseWallInput(value);
  if (!wanted) return null;

  // Start from "as if UTC", then correct by the Israel offset at that instant.
  let utc = Date.UTC(wanted.year, wanted.month - 1, wanted.day, wanted.hour, wanted.minute);
  for (let i = 0; i < 3; i++) {
    const shown = wallPartsInZone(new Date(utc));
    if (!shown) return null;
    const shownAsUtc = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute);
    const wantedAsUtc = Date.UTC(
      wanted.year,
      wanted.month - 1,
      wanted.day,
      wanted.hour,
      wanted.minute,
    );
    utc += wantedAsUtc - shownAsUtc;
  }

  const iso = new Date(utc).toISOString();
  // A wall time skipped by DST must not silently move forward.
  return toLocalPublicationInput(iso) === value ? iso : null;
}

/** Show a stored UTC instant in the Israel datetime-local field. */
export function toLocalPublicationInput(publishAt?: string | null): string {
  if (!publishAt) return "";
  const parts = wallPartsInZone(new Date(publishAt));
  return parts ? formatWallParts(parts) : "";
}

export function formatPublicationTime(publishAt: string): string {
  return new Date(publishAt).toLocaleString("en-GB", {
    timeZone: PUBLICATION_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });
}
