"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Panel } from "@/components/ui/card";
import { RadioCards, SegmentedControl, Switch } from "@/components/ui/choice";
import { ColorField } from "@/components/ui/color-field";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { TextList } from "@/components/ui/text-list";
import { contrastRatio, readableInk } from "@/lib/brand-color";
import type { ChatbotDraft } from "@/lib/chatbot-draft";
import { formatNumber } from "@/lib/format";
import { HoursEditor } from "./hours-editor";
import { LogoField } from "./logo-field";

export interface SectionProps {
  draft: ChatbotDraft;
  /** Changes top-level settings. */
  set: (change: Partial<ChatbotDraft>) => void;
  errors: Record<string, string>;
}

const LINK = "font-medium text-primary-text underline underline-offset-2";

function counter(value: string, max: number) {
  return (
    <span className="tnum">
      {formatNumber(value.length)} of {formatNumber(max)}
    </span>
  );
}

export function IdentitySection({ draft, set, errors }: SectionProps) {
  return (
    <Panel title="Name and voice" description="How your chatbot introduces itself and how it sounds.">
      <div className="grid gap-5">
        <Field label="Name" hint="Your shop's name or a person's name both work." error={errors.name}>
          <Input value={draft.name} maxLength={50} onChange={(event) => set({ name: event.target.value })} />
        </Field>
        <Field label="Welcome message" hint="The first thing visitors read when they open the chat." error={errors.welcome_message}>
          <Textarea
            rows={3}
            value={draft.welcome_message}
            maxLength={500}
            onChange={(event) => set({ welcome_message: event.target.value })}
          />
        </Field>
        <RadioCards
          legend="Tone"
          value={draft.tone}
          onChange={(tone) => set({ tone })}
          options={[
            { value: "friendly", label: "Friendly", hint: "Warm and relaxed" },
            { value: "professional", label: "Professional", hint: "Polite and formal" },
            { value: "concise", label: "Short", hint: "Straight to the point" },
          ]}
        />
      </div>
    </Panel>
  );
}

export function LookSection({ draft, set, onLogo }: SectionProps & { onLogo: (url: string | null) => void }) {
  const { appearance } = draft;
  const look = (change: Partial<ChatbotDraft["appearance"]>) => set({ appearance: { ...appearance, ...change } });
  const pale = contrastRatio(appearance.color, "#ffffff") < 1.6;
  return (
    <Panel title="Look" description="Match the chat to your website.">
      <div className="grid gap-6">
        <div className="grid gap-2">
          <ColorField label="Colour" value={appearance.color} onChange={(color) => look({ color })} />
          <p className="text-sm text-muted">
            Text on this colour is {readableInk(appearance.color) === "#ffffff" ? "white" : "black"}, chosen so it is easy to read.
            {pale && " It is close to white, so buttons get a thin outline to stay visible."}
          </p>
        </div>
        <LogoField url={appearance.logo_url} onChange={onLogo} />
        <div className="flex flex-wrap gap-x-8 gap-y-5">
          <SegmentedControl
            legend="Side of the page"
            hideLegend={false}
            value={appearance.position}
            onChange={(position) => look({ position })}
            options={[
              { value: "left", label: "Left" },
              { value: "right", label: "Right" },
            ]}
          />
          <SegmentedControl
            legend="Background"
            hideLegend={false}
            value={appearance.theme}
            onChange={(theme) => look({ theme })}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "auto", label: "Automatic" },
            ]}
          />
          <p className="-mt-3 w-full text-sm text-muted">Automatic follows the light or dark setting of the visitor&apos;s device.</p>
        </div>
      </div>
    </Panel>
  );
}

export function QuestionsSection({ draft, set, errors }: SectionProps) {
  return (
    <Panel title="Suggested questions" description="Buttons under the welcome message. They show visitors what they can ask.">
      <TextList
        legend="Questions"
        hideLegend
        hint="Up to 4. Choose ones your chatbot answers well."
        itemLabel="Question"
        addLabel="Add a question"
        max={4}
        values={draft.suggested_questions}
        onChange={(suggested_questions) => set({ suggested_questions })}
        error={errors.suggested_questions}
        inputProps={{ maxLength: 100, placeholder: "What are your opening hours?" }}
      />
    </Panel>
  );
}

export function ActionsSection({ draft, set }: SectionProps) {
  const { actions } = draft;
  const allow = (change: Partial<ChatbotDraft["actions"]>) => set({ actions: { ...actions, ...change } });
  return (
    <Panel title="What it may do" description="Besides answering questions.">
      <div className="grid gap-5">
        <Switch
          label="Collect contact details"
          hint="Saves the name and email of interested visitors under Leads."
          checked={actions.leads}
          onChange={(event) => allow({ leads: event.target.checked })}
        />
        <Switch
          label="Create tickets"
          hint="Turns a complaint or request into a ticket for your team."
          checked={actions.tickets}
          onChange={(event) => allow({ tickets: event.target.checked })}
        />
        <Switch
          label="Hand over to a person"
          hint="Visitors can ask for someone from your team. You reply in the Inbox."
          checked={actions.handoff}
          onChange={(event) => allow({ handoff: event.target.checked })}
        />
      </div>
    </Panel>
  );
}

const EXAMPLES = [
  "If someone asks about a discount, tell them to call the shop.",
  "Always mention that delivery is free above ₹2,000.",
  "Never promise a delivery date. Say that we confirm it by phone.",
  "When someone asks which product to choose, ask about their budget first.",
];

export function InstructionsSection({ draft, set, errors }: SectionProps) {
  const add = (text: string) => set({ instructions: [draft.instructions.trimEnd(), text].filter(Boolean).join("\n") });
  const unused = EXAMPLES.filter((example) => !draft.instructions.includes(example));
  return (
    <Panel title="Instructions" description="House rules, written the way you would brief a new colleague.">
      <div className="grid gap-4">
        <Field
          label="Your instructions"
          optional
          aside={counter(draft.instructions, 4000)}
          hint={
            <>
              One rule on each line works best. Put facts such as prices and opening times in{" "}
              <Link href="/knowledge" className={LINK}>
                Knowledge
              </Link>
              , so answers can show where they come from.
            </>
          }
          error={errors.instructions}
        >
          <Textarea rows={6} value={draft.instructions} maxLength={4000} onChange={(event) => set({ instructions: event.target.value })} />
        </Field>
        {unused.length > 0 && (
          <div>
            <p className="text-sm font-semibold">Examples to start from</p>
            <ul className="mt-1.5 grid gap-0.5">
              {unused.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    onClick={() => add(example)}
                    className="-mx-2 flex min-h-8 w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-muted hover:bg-hover hover:text-ink"
                  >
                    <Plus aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>
                      <span className="sr-only">Add: </span>
                      {example}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}

const DELAYS = [0, 3, 5, 8, 15, 30, 60, 120, 300];
const delayLabel = (seconds: number) =>
  seconds === 0
    ? "Right away"
    : seconds < 60
      ? `After ${seconds} seconds`
      : seconds % 60 === 0
        ? `After ${seconds / 60} ${seconds === 60 ? "minute" : "minutes"}`
        : `After ${seconds} seconds`;

export function GreetingSection({ draft, set, errors }: SectionProps) {
  const { greeting } = draft;
  const change = (next: Partial<ChatbotDraft["greeting"]>) => set({ greeting: { ...greeting, ...next } });
  const delays = [...new Set([...DELAYS, greeting.delay_seconds])].sort((a, b) => a - b);
  return (
    <Panel title="Greeting bubble" description="A short line next to the chat button that invites visitors to ask.">
      <div className="grid gap-5">
        <Switch label="Show a greeting" checked={greeting.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
        {greeting.enabled && (
          <>
            <Field label="Text" error={errors["greeting.text"]}>
              <Input value={greeting.text} maxLength={200} onChange={(event) => change({ text: event.target.value })} />
            </Field>
            <Field label="When it appears" error={errors["greeting.delay_seconds"]} className="max-w-64">
              <Select
                options={delays.map((seconds) => ({ value: String(seconds), label: delayLabel(seconds) }))}
                value={String(greeting.delay_seconds)}
                onChange={(event) => change({ delay_seconds: Number(event.target.value) })}
              />
            </Field>
          </>
        )}
      </div>
    </Panel>
  );
}

export function HoursSection({ draft, set, errors, timezone }: SectionProps & { timezone: string }) {
  const { hours } = draft;
  const change = (next: Partial<ChatbotDraft["hours"]>) => set({ hours: { ...hours, ...next } });
  return (
    <Panel title="Opening hours" description="The chatbot answers day and night. This is about when your team can reply.">
      <div className="grid gap-5">
        <Switch
          label="Tell visitors when you are closed"
          hint="Outside these hours, visitors who want a person see your message and can leave their details."
          checked={hours.enabled}
          onChange={(event) => change({ enabled: event.target.checked })}
        />
        {hours.enabled && (
          <>
            <HoursEditor days={hours.days} onChange={(days) => change({ days })} errors={errors} />
            <p className="-mt-2 text-sm text-muted">
              Times are in {timezone.replaceAll("_", " ")}.{" "}
              <Link href="/settings/workspace" className={LINK}>
                Change the time zone
              </Link>
            </p>
            <Field label="Message when you are closed" error={errors["hours.away_message"]}>
              <Textarea
                rows={3}
                value={hours.away_message}
                maxLength={300}
                onChange={(event) => change({ away_message: event.target.value })}
              />
            </Field>
          </>
        )}
      </div>
    </Panel>
  );
}

export function LinksSection({ draft, set, errors }: SectionProps) {
  return (
    <Panel title="Other ways to reach you" description="Shown as buttons in the chat when you fill them in.">
      <div className="grid gap-5">
        <Field
          label="WhatsApp number"
          optional
          hint="With the country code, for example +91 98765 43210."
          error={errors.whatsapp_number}
        >
          <Input
            type="tel"
            inputMode="tel"
            maxLength={20}
            value={draft.whatsapp_number ?? ""}
            onChange={(event) => set({ whatsapp_number: event.target.value })}
          />
        </Field>
        <Field label="Booking page" optional hint="Your page on Calendly, Cal.com or any other booking tool." error={errors.booking_url}>
          <Input
            type="url"
            inputMode="url"
            placeholder="https://cal.com/yourshop"
            value={draft.booking_url ?? ""}
            onChange={(event) => set({ booking_url: event.target.value })}
          />
        </Field>
      </div>
    </Panel>
  );
}

export function OriginsSection({ draft, set, errors }: SectionProps) {
  const itemErrors = Object.fromEntries(
    Object.entries(errors)
      .filter(([key]) => key.startsWith("allowed_origins."))
      .map(([key, message]) => [Number(key.split(".")[1]), message]),
  );
  return (
    <Panel title="Where it may appear" description="Stops other people from putting your chatbot on their website.">
      <TextList
        legend="Your websites"
        hideLegend
        hint={
          draft.allowed_origins.length > 0
            ? "The chat only appears on these websites, with or without www. Add your test website too if you use one."
            : "The list is empty, so the chat works on any website that has your code. Add yours to limit it."
        }
        itemLabel="Website"
        addLabel="Add a website"
        max={20}
        values={draft.allowed_origins}
        onChange={(allowed_origins) => set({ allowed_origins })}
        error={errors.allowed_origins}
        itemErrors={itemErrors}
        inputProps={{ type: "url", inputMode: "url", placeholder: "yourshop.com", maxLength: 200 }}
      />
    </Panel>
  );
}

export function ConsentSection({ draft, set, errors }: SectionProps) {
  const { consent } = draft;
  const change = (next: Partial<ChatbotDraft["consent"]>) => set({ consent: { ...consent, ...next } });
  return (
    <Panel title="Privacy" description="Ask visitors to agree before their first message.">
      <div className="grid gap-5">
        <Switch label="Ask for consent" checked={consent.enabled} onChange={(event) => change({ enabled: event.target.checked })} />
        {consent.enabled && (
          <>
            <Field label="What visitors agree to" error={errors["consent.text"]}>
              <Textarea rows={3} value={consent.text} maxLength={500} onChange={(event) => change({ text: event.target.value })} />
            </Field>
            <Field label="Link to your privacy policy" optional error={errors["consent.privacy_url"]}>
              <Input
                type="url"
                inputMode="url"
                placeholder="https://yourshop.com/privacy"
                value={consent.privacy_url ?? ""}
                onChange={(event) => change({ privacy_url: event.target.value })}
              />
            </Field>
          </>
        )}
      </div>
    </Panel>
  );
}

export function BrandLineSection({ draft, set, text, canHide }: SectionProps & { text: string; canHide: boolean }) {
  let hint: ReactNode = "Shown in small text below the message box.";
  if (!canHide) {
    hint = (
      <>
        Your plan includes this line. You can remove it on a higher plan.{" "}
        <Link href="/settings/billing" className={LINK}>
          See plans
        </Link>
      </>
    );
  }
  return (
    <Panel title="Line under the chat">
      <Switch
        label={`Show “${text}”`}
        hint={hint}
        disabled={!canHide}
        checked={draft.show_powered_by || !canHide}
        onChange={(event) => set({ show_powered_by: event.target.checked })}
      />
    </Panel>
  );
}
