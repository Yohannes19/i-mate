import { describe, expect, it } from "vitest";
import {
  addDays,
  formatDay,
  formatMonth,
  isISODate,
  monthBounds,
  monthKey,
  shiftMonth,
  toISODate,
} from "./dates";
import { formatCents, parseAmountToCents, sumCents } from "./money";
import { estimateOneRepMaxGrams, formatEstimateKg, formatKg, parseKgToGrams } from "./weight";

describe("parseAmountToCents", () => {
  it.each([
    ["3.50", 350],
    ["3,50", 350],
    ["12", 1200],
    ["12.5", 1250],
    ["€12.50", 1250],
    ["  7 ", 700],
    ["0.99", 99],
    ["0,05", 5],
    ["1,234.56", 123456],
    ["1.234,56", 123456],
    ["1234", 123400],
    ["12.", 1200], // a phone keypad produces this mid-entry; harmless
  ])("reads %s as %i cents", (text, cents) => {
    expect(parseAmountToCents(text)).toBe(cents);
  });

  it.each([
    "", "abc", "-5", "0", "0.00", "3.505", "1,2,3x", ".5", "1e3", "∞",
    "1,234", "1.234", // ambiguous: a thousand, or three decimals? never guess with money
  ])(
    "rejects %j",
    (text) => {
      expect(parseAmountToCents(text)).toBeNull();
    },
  );

  it("never goes through a float, so amounts are exact", () => {
    // 0.1 + 0.2 !== 0.3 in floating point; in cents it is exactly 30.
    expect(parseAmountToCents("0.10")! + parseAmountToCents("0.20")!).toBe(
      parseAmountToCents("0.30"),
    );
    expect(parseAmountToCents("19.99")).toBe(1999);
    expect(parseAmountToCents("1.15")).toBe(115); // 1.15 * 100 = 114.99999 as a float
  });

  it("refuses absurd amounts", () => {
    expect(parseAmountToCents("1000000.01")).toBeNull();
    expect(parseAmountToCents("1000000")).toBe(100_000_000);
  });
});

describe("formatCents and sumCents", () => {
  it("formats euros", () => {
    expect(formatCents(350)).toBe("€3.50");
    expect(formatCents(123456)).toBe("€1,234.56");
    expect(formatCents(5)).toBe("€0.05");
  });
  it("sums whole cents exactly", () => {
    expect(sumCents([10, 20, 5])).toBe(35);
    expect(sumCents([])).toBe(0);
  });
});

describe("dates", () => {
  it("uses the local calendar, not UTC", () => {
    // 00:30 local on 3 Dec must be the 3rd, whatever UTC says.
    expect(toISODate(new Date(2026, 11, 3, 0, 30))).toBe("2026-12-03");
    expect(toISODate(new Date(2026, 11, 3, 23, 59))).toBe("2026-12-03");
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29"); // leap year
  });

  it("validates real calendar dates", () => {
    expect(isISODate("2026-12-03")).toBe(true);
    expect(isISODate("2026-02-31")).toBe(false);
    expect(isISODate("2026-13-01")).toBe(false);
    expect(isISODate("26-12-03")).toBe(false);
  });

  it("handles months", () => {
    expect(monthKey("2026-12-03")).toBe("2026-12");
    expect(monthBounds("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthBounds("2028-02").to).toBe("2028-02-29");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(formatMonth("2026-12")).toBe("December 2026");
  });

  it("labels days relative to today", () => {
    expect(formatDay("2026-12-03", "2026-12-03")).toBe("Today");
    expect(formatDay("2026-12-02", "2026-12-03")).toBe("Yesterday");
    expect(formatDay("2026-11-28", "2026-12-03")).toBe("Sat 28 Nov");
  });
});

describe("weights", () => {
  it.each([
    ["62.5", 62500],
    ["62,5", 62500],
    ["60", 60000],
    ["60kg", 60000],
    ["0", 0],
    ["2.125", 2125],
  ])("reads %s kg as %i g", (text, grams) => {
    expect(parseKgToGrams(text)).toBe(grams);
  });

  it.each(["", "-1", "abc", "62.5555", "1e3", "2000"])("rejects %j", (text) => {
    expect(parseKgToGrams(text)).toBeNull();
  });

  it("formats without trailing zeros", () => {
    expect(formatKg(62500)).toBe("62.5");
    expect(formatKg(60000)).toBe("60");
    expect(formatKg(2125)).toBe("2.125");
    expect(formatKg(0)).toBe("0");
  });

  it("shows estimates to 0.1 kg, never to the gram", () => {
    expect(formatEstimateKg(79167)).toBe("79.2");
    expect(formatEstimateKg(82333)).toBe("82.3");
    expect(formatEstimateKg(80000)).toBe("80");
    expect(formatEstimateKg(0)).toBe("0");
  });

  it("estimates a one-rep max so sets with different reps can be compared", () => {
    expect(estimateOneRepMaxGrams(100000, 1)).toBe(100000);
    expect(estimateOneRepMaxGrams(100000, 10)).toBe(133333);
    expect(estimateOneRepMaxGrams(100000, 0)).toBe(0);
  });
});
