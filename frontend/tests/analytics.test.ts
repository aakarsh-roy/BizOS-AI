import { describe, expect, it } from "vitest";
import { byPeriod, hourGrid, hourLabel, previousRate, rangeProblem, relativeChange } from "@/lib/analytics";
import { addDays, daysBetween, todayIn } from "@/lib/days";

describe("days", () => {
  it("uses the day where the business is", () => {
    const evening = new Date("2026-03-09T20:00:00Z");
    expect(todayIn("Asia/Kolkata", evening)).toBe("2026-03-10");
    expect(todayIn("America/New_York", evening)).toBe("2026-03-09");
  });

  it("counts across months and leap days", () => {
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-25", "2027-01-02")).toBe(9);
  });
});

describe("numbers", () => {
  it("compares only when there was enough before", () => {
    expect(relativeChange(12, 10)).toBeCloseTo(0.2);
    expect(relativeChange(3, 1)).toBeNull();
    expect(relativeChange(3, 0)).toBeNull();
  });

  it("never shows a missing rate as zero", () => {
    expect(previousRate(null, "the week before")).toBe("No data from the week before");
    expect(previousRate(0, "the week before")).toBe("0% the week before");
  });

  it("adds long periods up per week without losing anything", () => {
    const daily = Array.from({ length: 100 }, (_, index) => ({ date: addDays("2026-01-01", index), conversations: 1, leads: 2, tickets: 0, handoffs: 0 }));
    const { unit, rows } = byPeriod(daily);
    expect(unit).toBe("week");
    expect(rows).toHaveLength(15);
    expect(rows.reduce((sum, row) => sum + row.conversations, 0)).toBe(100);
    expect(byPeriod(daily.slice(0, 30)).unit).toBe("day");
  });

  it("places busy hours in the grid and finds the busiest", () => {
    const { rows, max, busiest } = hourGrid([
      { weekday: 0, hour: 9, count: 2 },
      { weekday: 6, hour: 23, count: 5 },
    ]);
    expect([rows[0][9], rows[6][23], rows[3][3], max]).toEqual([2, 5, 0, 5]);
    expect(busiest).toEqual({ weekday: 6, hour: 23, count: 5 });
    expect([0, 9, 12, 23].map(hourLabel)).toEqual(["12 am", "9 am", "12 pm", "11 pm"]);
  });

  it("explains a date range the server would refuse", () => {
    const today = "2026-12-26";
    expect(rangeProblem("2026-12-01", "2026-12-20", today)).toBeUndefined();
    expect(rangeProblem("", "2026-12-20", today)).toMatch(/both/);
    expect(rangeProblem("2026-12-21", "2026-12-20", today)).toMatch(/before/);
    expect(rangeProblem("2025-01-01", "2026-12-20", today)).toMatch(/one year/);
    expect(rangeProblem("2026-12-21", "2026-12-27", today)).toMatch(/future/);
  });
});
