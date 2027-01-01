const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

const WEEKDAYS: Readonly<Record<string, number>> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function stripLeadingBom(value: string): string {
  return value.startsWith("\uFEFF") ? value.slice(1) : value;
}

function isRealCalendarDay(value: string): boolean {
  if (typeof value !== "string") return false;
  const cleaned = stripLeadingBom(value).trim();
  if (!ISO_DATE_RE.test(cleaned)) return false;
  const date = new Date(`${cleaned}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return false;
  try {
    return date.toISOString().slice(0, 10) === cleaned;
  } catch {
    return false;
  }
}

export function isCalendarDay(value: unknown): value is string {
  return typeof value === "string" && isRealCalendarDay(value);
}

export function daysBetween(start: string, end: string): number {
  if (typeof start !== "string" || typeof end !== "string") return Infinity;
  const cleanedStart = stripLeadingBom(start).trim();
  const cleanedEnd = stripLeadingBom(end).trim();
  if (!isCalendarDay(cleanedStart) || !isCalendarDay(cleanedEnd)) return Infinity;
  const startTime = new Date(`${cleanedStart}T00:00:00Z`).getTime();
  const endTime = new Date(`${cleanedEnd}T00:00:00Z`).getTime();
  return Math.round((endTime - startTime) / 86_400_000);
}

export function formatIsoDate(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  try {
    return date.toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

function utcToday(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function toUtcDay(value: Date | string): Date | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  if (typeof value !== "string") return null;
  const cleaned = stripLeadingBom(value).trim();
  if (isRealCalendarDay(cleaned)) return new Date(`${cleaned}T00:00:00Z`);
  if (ISO_TIMESTAMP_RE.test(cleaned)) {
    const parsed = new Date(cleaned);
    if (Number.isNaN(parsed.getTime())) return null;
    let isoDate: string;
    try {
      isoDate = parsed.toISOString().slice(0, 10);
    } catch {
      return null;
    }
    if (!isRealCalendarDay(isoDate) || isoDate !== cleaned.slice(0, 10)) return null;
    return new Date(`${isoDate}T00:00:00Z`);
  }
  return null;
}

function addUtcDays(days: number, baseDate: Date = utcToday()): string | null {
  if (!Number.isSafeInteger(days)) return null;
  if (Math.abs(days) > 100_000_000) return null;
  const timestamp = baseDate.getTime() + days * 86_400_000;
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  let iso: string;
  try {
    iso = date.toISOString().slice(0, 10);
  } catch {
    return null;
  }
  return isRealCalendarDay(iso) ? iso : null;
}

export function parseRelativeDate(value: unknown, baseDate?: Date | string): string | null {
  if (typeof value !== "string") return null;
  const phrase = stripLeadingBom(value).trim().toLowerCase();
  const resolvedBase = baseDate === undefined ? utcToday() : toUtcDay(baseDate);
  if (!resolvedBase) return null;

  if (phrase === "today") return formatIsoDate(resolvedBase);
  if (phrase === "tomorrow") return addUtcDays(1, resolvedBase);
  if (phrase === "yesterday") return addUtcDays(-1, resolvedBase);

  const weekdayMatch = phrase.match(/^next\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  if (weekdayMatch) {
    const targetDay = WEEKDAYS[weekdayMatch[1]];
    for (let offset = 1; offset <= 7; offset += 1) {
      const candidate = new Date(resolvedBase.getTime() + offset * 86_400_000);
      if (candidate.getUTCDay() === targetDay) return formatIsoDate(candidate);
    }
    return null;
  }

  const relativeMatch = phrase.match(/^in\s+(\d+)\s+(day|days|week|weeks)$/);
  if (relativeMatch) {
    const amount = Number(relativeMatch[1]);
    if (!Number.isSafeInteger(amount) || amount < 0) return null;
    const multiplier = relativeMatch[2].startsWith("week") ? 7 : 1;
    const totalDays = amount * multiplier;
    if (!Number.isSafeInteger(totalDays)) return null;
    return addUtcDays(totalDays, resolvedBase);
  }

  return null;
}

export function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = stripLeadingBom(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v)) return false;
  const parsed = new Date(v);
  if (Number.isNaN(parsed.getTime())) return false;
  let iso: string;
  try {
    iso = parsed.toISOString();
  } catch {
    return false;
  }
  if (v.includes(".")) {
    const fractionMatch = v.match(/\.(\d{1,3})Z$/);
    if (!fractionMatch) return false;
    const normalized = v.replace(fractionMatch[0], `.${fractionMatch[1].padEnd(3, "0")}Z`);
    return iso === normalized;
  }
  return iso.replace(/\.000Z$/, "Z") === v;
}
