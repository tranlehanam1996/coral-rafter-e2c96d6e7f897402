import { describe, expect, it } from "vitest";
import { daysBetween, formatIsoDate, isCalendarDay, isTimestamp, parseRelativeDate } from "../src/core/date-utils";

describe("date utilities", () => {
  it("calculates day distance", () => {
    expect(daysBetween("2026-08-19", "2026-08-20")).toBe(1);
  });

  it("formats ISO dates", () => {
    expect(formatIsoDate(new Date("2026-08-20T12:00:00Z"))).toBe("2026-08-20");
  });

  it("accepts only real calendar dates", () => {
    expect(isCalendarDay("2026-08-20")).toBe(true);
    expect(isCalendarDay("2026-02-30")).toBe(false);
    expect(isCalendarDay(42)).toBe(false);
  });

  it("trims surrounding whitespace in calendar day validation", () => {
    expect(isCalendarDay(" 2026-08-20 ")).toBe(true);
    expect(daysBetween(" 2026-08-19 ", " 2026-08-20 ")).toBe(1);
  });

  it("returns Infinity for non-string calendar day inputs", () => {
    expect(daysBetween(42 as any, "2026-08-20")).toBe(Infinity);
  });

  it("resolves relative date phrases", () => {
    expect(parseRelativeDate("today")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(parseRelativeDate("not a date")).toBeNull();
  });

  it("returns null for relative dates that overflow the calendar", () => {
    expect(parseRelativeDate("in 999999999 days")).toBeNull();
  });

  it("returns null for unsafe integer day counts", () => {
    expect(parseRelativeDate("in 9007199254740991 weeks")).toBeNull();
  });

  it("resolves next weekday to a UTC calendar day matching that weekday", () => {
    const result = parseRelativeDate("next monday");
    expect(result).not.toBeNull();
    expect(new Date(`${result}T00:00:00Z`).getUTCDay()).toBe(1);
  });

  it("resolves tomorrow to the following UTC calendar day", () => {
    const today = parseRelativeDate("today")!;
    const tomorrow = parseRelativeDate("tomorrow")!;
    expect(daysBetween(today, tomorrow)).toBe(1);
  });

  it("resolves yesterday to the previous UTC calendar day", () => {
    const today = parseRelativeDate("today")!;
    const yesterday = parseRelativeDate("yesterday")!;
    expect(daysBetween(yesterday, today)).toBe(1);
  });

  it("resolves in N days", () => {
    const today = parseRelativeDate("today")!;
    const later = parseRelativeDate("in 3 days")!;
    expect(daysBetween(today, later)).toBe(3);
  });

  it("resolves in N weeks", () => {
    const today = parseRelativeDate("today")!;
    const later = parseRelativeDate("in 2 weeks")!;
    expect(daysBetween(today, later)).toBe(14);
  });

  it("resolves relative dates against an explicit UTC base date", () => {
    expect(parseRelativeDate("today", "2026-08-20")).toBe("2026-08-20");
    expect(parseRelativeDate("tomorrow", new Date("2026-08-20T15:30:00Z"))).toBe("2026-08-21");
    expect(parseRelativeDate("in 2 days", "2026-08-20")).toBe("2026-08-22");
    expect(parseRelativeDate("yesterday", "2026-08-20")).toBe("2026-08-19");
  });

  it("resolves relative dates against an explicit UTC timestamp base", () => {
    expect(parseRelativeDate("today", "2026-08-20T15:30:00Z")).toBe("2026-08-20");
    expect(parseRelativeDate("tomorrow", "2026-08-20T15:30:00Z")).toBe("2026-08-21");
    expect(parseRelativeDate("in 2 days", "2026-08-20T15:30:00.25Z")).toBe("2026-08-22");
    expect(parseRelativeDate("yesterday", "2026-08-20T00:00:00Z")).toBe("2026-08-19");
  });

  it("returns null for an invalid explicit base date", () => {
    expect(parseRelativeDate("today", "not-a-date")).toBeNull();
    expect(parseRelativeDate("today", new Date("invalid"))).toBeNull();
    expect(parseRelativeDate("today", "2026-02-30T00:00:00Z")).toBeNull();
  });

  it("returns null for a non-string relative date base", () => {
    expect(parseRelativeDate("today", 42 as any)).toBeNull();
  });
});

describe("timestamp validation", () => {
  it("accepts valid UTC timestamps", () => {
    expect(isTimestamp("2026-08-01T00:00:00Z")).toBe(true);
  });

  it("accepts fractional-second timestamps", () => {
    expect(isTimestamp("2026-08-01T00:00:00.5Z")).toBe(true);
    expect(isTimestamp("2026-08-01T00:00:00.12Z")).toBe(true);
    expect(isTimestamp("2026-08-01T00:00:00.123Z")).toBe(true);
  });

  it("rejects invalid timestamps", () => {
    expect(isTimestamp("not a timestamp")).toBe(false);
    expect(isTimestamp(42 as any)).toBe(false);
    expect(isTimestamp("2026-02-30T00:00:00Z")).toBe(false);
    expect(isTimestamp("2026-08-01T00:00:00.1234Z")).toBe(false);
  });

  it("trims and strips a leading BOM", () => {
    expect(isTimestamp(" 2026-08-01T00:00:00Z ")).toBe(true);
    expect(isTimestamp("\uFEFF2026-08-01T00:00:00Z")).toBe(true);
  });
});
