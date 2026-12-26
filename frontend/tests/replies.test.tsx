import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { SWRConfig } from "swr";
import { afterEach, expect, it, vi } from "vitest";
import { useConversation } from "@/components/inbox/use-conversation";
import { ToastProvider } from "@/components/ui/toast";
import { drafts, forgetReplies, replies } from "@/lib/replies";

vi.mock("@/components/app/session", () => ({ useSession: () => ({ user: { id: "u1", name: "Ravi" } }) }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <ToastProvider>{children}</ToastProvider>
  </SWRConfig>
);

afterEach(() => {
  vi.unstubAllGlobals();
  forgetReplies();
});

it("keeps a reply that failed after the agent moved on to another chat", async () => {
  let fail = () => {};
  vi.stubGlobal("fetch", (url: string) =>
    url.endsWith("/reply")
      ? new Promise((_, reject) => {
          fail = () => reject(new TypeError("Failed to fetch"));
        })
      : Promise.resolve(Response.json({ conversation: { status: "human" }, messages: [], tickets: [], leads: [], status: "human" })),
  );
  const first = renderHook(() => useConversation("c1", () => {}), { wrapper });
  await waitFor(() => expect(first.result.current.data).toBeDefined());
  act(() => first.result.current.send("On my way"));
  expect(first.result.current.outgoing).toMatchObject([{ text: "On my way", error: null }]);
  await waitFor(() => expect(replies.sending("c1")).toBe(true));
  first.unmount();
  await act(async () => fail());
  await waitFor(() => expect(replies.sending("c1")).toBe(false));

  const again = renderHook(() => useConversation("c1", () => {}), { wrapper });
  expect(again.result.current.outgoing).toMatchObject([{ text: "On my way", error: expect.stringContaining("reach the server") }]);
  act(() => again.result.current.discard(again.result.current.outgoing[0]));
  expect(again.result.current.outgoing).toEqual([]);
});

it("forgets typed text on logout", () => {
  drafts.set("c1", "half a sentence");
  replies.add("c1", "not sent");
  forgetReplies();
  expect(drafts.size).toBe(0);
  expect(replies.get("c1")).toEqual([]);
});
