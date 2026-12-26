import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { afterEach, expect, it, vi } from "vitest";
import { KnowledgeStep } from "@/components/onboarding/knowledge-step";
import { ToastProvider } from "@/components/ui/toast";

const page = (items: unknown[]) => ({ items, total: items.length, page: 1, page_size: 20 });
const answer = { id: "a1", type: "answer", title: "Do you take UPI?", status: "processing", error: null, progress: null };

function show(items: unknown[], onNext = vi.fn()) {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(page(items))));
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ToastProvider>
        <KnowledgeStep onNext={onNext} />
      </ToastProvider>
    </SWRConfig>,
  );
  return onNext;
}

afterEach(() => vi.unstubAllGlobals());

it("does not say it reads a website while it saves a written answer", async () => {
  show([answer]);
  await screen.findByText("Do you take UPI?");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Teach your chatbot its first answers");
});

it("asks before a typed answer is left behind", async () => {
  const onNext = show([]);
  await userEvent.type(screen.getByLabelText("Your answer"), "Yes, UPI and cards.");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(onNext).not.toHaveBeenCalled();
  await userEvent.click(await screen.findByRole("button", { name: "Continue without it" }));
  await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
});
