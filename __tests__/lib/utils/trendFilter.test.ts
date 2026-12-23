import { getTrendDateFilter } from "@/lib/utils/trendFilter";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe("getTrendDateFilter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should return null for 'all' period", () => {
    const result = getTrendDateFilter("all");
    expect(result).toBeNull();
  });

  it("should return date approximately 1 month ago for 'month' period", () => {
    const base = new Date(2026, 5, 15, 10, 30, 0);
    const result = getTrendDateFilter("month", base);
    expect(result).not.toBeNull();

    const date = new Date(result!);
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(4);
    expect(date.getDate()).toBe(15);
  });

  it("should clamp month-end dates for non-leap years (Mar 31 -> Feb 28)", () => {
    const base = new Date(2026, 2, 31, 12, 0, 0);
    const result = getTrendDateFilter("month", base);
    const date = new Date(result!);
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(1);
    expect(date.getDate()).toBe(28);
  });

  it("should clamp month-end dates for leap years (Mar 31 -> Feb 29)", () => {
    const base = new Date(2024, 2, 31, 12, 0, 0);
    const result = getTrendDateFilter("month", base);
    const date = new Date(result!);
    expect(date.getFullYear()).toBe(2024);
    expect(date.getMonth()).toBe(1);
    expect(date.getDate()).toBe(29);
  });

  it("should roll over year boundary correctly (Jan 15 -> Dec 15 prev year)", () => {
    const base = new Date(2026, 0, 15, 8, 0, 0);
    const result = getTrendDateFilter("month", base);
    const date = new Date(result!);
    expect(date.getFullYear()).toBe(2025);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(15);
  });

  it("should return date 1 week ago for 'week' period", () => {
    const base = new Date("2026-06-15T10:30:00.000Z");
    const result = getTrendDateFilter("week", base);
    expect(result).toBe(new Date(base.getTime() - 7 * MS_PER_DAY).toISOString());
  });

  it("should return date 1 day ago for 'day' period", () => {
    const base = new Date("2026-06-15T10:30:00.000Z");
    const result = getTrendDateFilter("day", base);
    expect(result).toBe(new Date(base.getTime() - MS_PER_DAY).toISOString());
  });

  it("should return ISO string format", () => {
    const result = getTrendDateFilter("day");
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});
