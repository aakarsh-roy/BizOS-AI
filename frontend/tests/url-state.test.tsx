import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUrlState } from "@/hooks/use-url-state";
import { LEADS_URL, TICKETS_URL } from "@/lib/records";
import { day, patchQuery, readUrl } from "@/lib/url-state";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const read = (query: string) => readUrl(new URLSearchParams(query), TICKETS_URL);

describe("filters in the address", () => {
  it("reads what the server understands and ignores the rest", () => {
    expect(read("status=open&priority=urgent&q=%20brake%20&page=3")).toMatchObject({ status: "open", priority: "urgent", q: "brake", page: "3" });
    expect(read("status=nonsense&priority=1&page=-2")).toMatchObject({ status: "", priority: "", page: "" });
    expect(read("page=1").page).toBe("");
  });

  it("accepts only real days", () => {
    expect(day()("2026-02-09")).toBe("2026-02-09");
    expect(day()("2026-13-40")).toBe("");
    expect(day()("yesterday")).toBe("");
  });

  it("changes one filter and leaves the others alone", () => {
    expect(patchQuery("?status=open&q=brake&page=4", { status: "closed", page: "" })).toBe("?status=closed&q=brake");
    expect(patchQuery("?status=open", { status: "" })).toBe("");
  });
});

describe("useUrlState", () => {
  beforeEach(() => window.history.replaceState(null, "", "/leads?status=new"));

  it("adds a step to the history only for an opened record", () => {
    const { result, rerender } = renderHook(() => useUrlState(LEADS_URL));
    expect(result.current[0].status).toBe("new");
    const before = window.history.length;

    act(() => result.current[1]({ q: "asha" }));
    expect(window.location.search).toBe("?status=new&q=asha");
    expect(window.history.length).toBe(before);

    act(() => result.current[1]({ id: "abc" }, { push: true }));
    rerender();
    expect(window.history.length).toBe(before + 1);
    expect(result.current[0]).toMatchObject({ id: "abc", q: "asha", status: "new" });
  });
});
