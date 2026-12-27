import { createHmac } from "node:crypto";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoursEditor } from "@/components/chatbot/hours-editor";
import { FileDrop } from "@/components/knowledge/file-drop";
import { ToastProvider } from "@/components/ui/toast";
import { changedPart, cleanDraft, draftProblems, type ChatbotDraft } from "@/lib/chatbot-draft";
import { copyToOpenDays, hoursProblems, timeLabel, timeOptions, type Days } from "@/lib/hours";
import { planIncludes } from "@/lib/plan-features";
import type { Workspace } from "@/types";
import { SIGNATURE_SAMPLES } from "@/lib/webhook-samples";

const nine = { open: "09:00", close: "18:00" };
const days: Days = { mon: { ...nine }, tue: { ...nine }, wed: { ...nine }, thu: { ...nine }, fri: { ...nine }, sat: null, sun: null };
const saved: ChatbotDraft = {
  name: "Asha",
  welcome_message: "Hello",
  tone: "friendly",
  instructions: "",
  actions: { leads: true, tickets: true, handoff: true },
  appearance: { color: "#0b5d4a", position: "right", theme: "light", logo_url: null },
  suggested_questions: ["Do you deliver?"],
  allowed_origins: [],
  greeting: { enabled: false, delay_seconds: 8, text: "Need help?" },
  consent: { enabled: false, text: "I agree", privacy_url: null },
  hours: { enabled: true, away_message: "We are closed", days },
  booking_url: null,
  whatsapp_number: null,
  show_powered_by: true,
};
const changes = (draft: ChatbotDraft) => changedPart(saved, cleanDraft(draft, saved));

afterEach(() => vi.unstubAllGlobals());

describe("unsaved chatbot changes", () => {
  it("sees no change in spaces, empty rows and cleared optional fields", () => {
    expect(
      changes({ ...saved, name: "Asha ", suggested_questions: ["Do you deliver?", " "], booking_url: "", whatsapp_number: " " }),
    ).toEqual({});
  });

  it("sends only what differs inside an object, and a day as a whole", () => {
    expect(
      changes({
        ...saved,
        appearance: { ...saved.appearance, color: "#8c2f39" },
        hours: { ...saved.hours, days: { ...days, mon: { open: "09:00", close: "20:00" }, tue: null } },
      }),
    ).toEqual({ appearance: { color: "#8c2f39" }, hours: { days: { mon: { open: "09:00", close: "20:00" }, tue: null } } });
  });

  it("does not let a hidden mistake block saving", () => {
    const draft = { ...saved, greeting: { enabled: false, delay_seconds: 5, text: "" } };
    expect(draftProblems(draft)).toEqual({});
    expect(changes(draft)).toEqual({});
    expect(draftProblems({ ...draft, greeting: { ...draft.greeting, enabled: true } })).toHaveProperty(["greeting.text"]);
  });

  it("finds the website that is not an address", () => {
    expect(draftProblems({ ...saved, allowed_origins: ["shop.com", "localhost:3000", "my shop"] })).toEqual({
      "allowed_origins.2": "Enter a web address like yourshop.com",
    });
  });
});

describe("opening hours", () => {
  it("names times the way people say them", () => {
    expect(["00:00", "09:30", "12:00", "24:00"].map(timeLabel)).toEqual(["12:00 am", "9:30 am", "12:00 pm", "Midnight"]);
  });

  it("offers the end of the day only for closing, and keeps an unusual saved time", () => {
    const values = (kind: "open" | "close", now: string) => timeOptions(kind, now).map((option) => option.value);
    expect(values("open", "09:00")).not.toContain("24:00");
    expect(values("close", "18:00")).not.toContain("00:00");
    expect(values("close", "18:15").slice(35, 38)).toEqual(["18:00", "18:15", "18:30"]);
  });

  it("offers closing times after midnight, after the later ones", () => {
    const options = timeOptions("close", "01:00", "18:00");
    expect(options[0].label).toBe("6:30 pm");
    const values = options.map((option) => option.value);
    expect(values.indexOf("01:00")).toBeGreaterThan(values.indexOf("24:00"));
    expect(options.some((option) => option.value === "18:00")).toBe(false);
    expect(hoursProblems({ ...days, mon: { open: "18:00", close: "01:00" } })).toEqual({});
  });

  it("copies one day to the open days only", () => {
    const next = copyToOpenDays({ ...days, mon: { open: "10:00", close: "20:00" } }, "mon");
    expect(next.fri).toEqual({ open: "10:00", close: "20:00" });
    expect(next.sun).toBeNull();
  });

  it("lets the owner close a day and explains a wrong time", async () => {
    function Editor() {
      const [value, setValue] = useState(days);
      return <HoursEditor days={value} onChange={setValue} errors={hoursProblems(value)} />;
    }
    render(<Editor />);
    await userEvent.selectOptions(screen.getByLabelText("Monday: opens at"), "18:00");
    expect(screen.getByLabelText("Monday: closes at")).toHaveAccessibleDescription("Opening and closing time cannot be the same.");
    await userEvent.click(screen.getByLabelText("Monday"));
    expect(screen.queryByLabelText("Monday: closes at")).not.toBeInTheDocument();
    expect(screen.queryByText("Opening and closing time cannot be the same.")).not.toBeInTheDocument();
  });
});

describe("FileDrop", () => {
  it("shows a result for each file and stops when the plan is full", async () => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(reply(201, { source: { id: "1" } }))
      .mockResolvedValueOnce(reply(402, { error: { code: "limit_reached", message: "Your plan includes 10 knowledge items." } }));
    vi.stubGlobal("fetch", fetch);
    const onAdded = vi.fn();
    const { container } = render(
      <ToastProvider>
        <FileDrop onAdded={onAdded} />
      </ToastProvider>,
    );
    const file = (name: string) => new File(["text"], name);
    await userEvent.upload(
      container.querySelector("input")!,
      [file("prices.txt"), file("photo.gif"), file("policy.pdf"), file("more.pdf")],
      { applyAccept: false },
    );
    expect(await screen.findByRole("link", { name: "See plans" })).toHaveAttribute("href", "/settings/billing");
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "prices.txtAdded",
      expect.stringContaining("can't be read"),
      "policy.pdfNot uploaded.",
      "more.pdfNot uploaded.",
    ]);
    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("plans", () => {
  it("follows the features the server sends", () => {
    const starter = { plan: "starter", plan_features: ["resync"] } as unknown as Workspace;
    expect(planIncludes(starter, "resync")).toBe(true);
    expect(planIncludes(starter, "hide_brand")).toBe(false);
  });
});

describe("webhook signature sample", () => {
  it("accepts a real signature and refuses a changed or old event", async () => {
    const { isGenuine } = (await import(
      /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(SIGNATURE_SAMPLES.node)}`
    )) as { isGenuine: (body: string, header: string, secret: string) => boolean };
    const sign = (time: number, body: string) =>
      `t=${time},v1=${createHmac("sha256", "whsec_test").update(`${time}.${body}`).digest("hex")}`;
    const now = Math.floor(Date.now() / 1000);
    const body = '{"type":"lead.created"}';
    expect(isGenuine(body, sign(now, body), "whsec_test")).toBe(true);
    expect(isGenuine(`${body} `, sign(now, body), "whsec_test")).toBe(false);
    expect(isGenuine(body, sign(now - 600, body), "whsec_test")).toBe(false);
  });
});
