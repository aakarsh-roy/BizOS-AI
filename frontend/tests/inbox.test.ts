import { describe, expect, it } from "vitest";
import { newlyWaiting } from "@/components/app/waiting";
import { mergeMessages, noteForTeam, previewText } from "@/lib/inbox";
import type { Conversation, Message } from "@/types";

const message = (id: string, created_at: string, extra: Partial<Message> = {}): Message => ({
  id,
  role: "visitor",
  text: id,
  author: null,
  sources: [],
  actions: [],
  feedback: null,
  answered: null,
  created_at,
  ...extra,
});

describe("mergeMessages", () => {
  const first = message("a1", "2026-01-05T10:00:00+00:00");
  const second = message("a2", "2026-01-05T10:00:01.500000+00:00");

  it("shows a message once when two checks overlap", () => {
    expect(mergeMessages([first, second], [second]).map(({ id }) => id)).toEqual(["a1", "a2"]);
  });

  it("keeps the newer copy, which may carry feedback", () => {
    const rated = { ...first, feedback: "up" as const };
    expect(mergeMessages([first, second], [rated])[0].feedback).toBe("up");
  });

  it("puts a late arrival in its place, also when one time has no milliseconds", () => {
    const between = message("a3", "2026-01-05T10:00:01+00:00");
    expect(mergeMessages([first, second], [between]).map(({ id }) => id)).toEqual(["a1", "a3", "a2"]);
  });

  it("orders messages of the same millisecond by ID, like the server", () => {
    const twin = message("a0", first.created_at);
    expect(mergeMessages([first], [twin]).map(({ id }) => id)).toEqual(["a0", "a1"]);
  });

  it("returns the same list when nothing arrived, so nothing is drawn again", () => {
    const list = [first];
    expect(mergeMessages(list, [])).toBe(list);
  });
});

describe("text for the team", () => {
  it("removes formatting and source marks from the preview", () => {
    expect(previewText("**Open** from [10 am](https://x.in/hours) [1][2]")).toBe("Open from 10 am");
    expect(previewText("- First point")).toBe("First point");
  });

  it("turns the visitor's note around", () => {
    expect(noteForTeam("You asked to talk to a person")).toBe("The visitor asked to talk to a person");
    expect(noteForTeam("Ravi joined the chat")).toBe("Ravi joined the chat");
  });
});

describe("newlyWaiting", () => {
  const waiting = (id: string) => ({ id }) as Conversation;

  it("stays silent about people who were already waiting when the page opened", () => {
    expect(newlyWaiting(null, [waiting("1")])).toEqual([]);
  });

  it("reports only the ones that were not there at the last check", () => {
    expect(newlyWaiting(new Set(["1"]), [waiting("2"), waiting("1")])).toEqual(["2"]);
  });
});
