import { ArrowRight, Check, ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { HeroScene } from "@/components/marketing/hero-scene";
import { LiveDemo } from "@/components/marketing/live-demo";
import { Badge, StatusPill } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button-styles";
import { getBrand } from "@/lib/brand";
import { formatNumber } from "@/lib/format";
import { PLANS, PRICING_NOTE, showPricing } from "@/lib/pricing";
import { getPublicInfo } from "@/lib/public-info";
import { cn } from "@/lib/utils";

export default async function LandingPage() {
  const { name, supportEmail } = getBrand();
  const { demoBotId, signupEnabled } = await getPublicInfo();
  const pricing = showPricing();

  return (
    <>
      <section className="mx-auto grid max-w-6xl gap-10 px-4 pt-10 pb-14 sm:px-6 sm:pt-16 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:pb-20">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Someone at your website&apos;s front desk, day and night</h1>
          <p className="mt-5 max-w-lg text-lg text-muted">
            Give {name} your website and files. It answers customer questions, shows where each answer came from, and calls
            you when a person is needed.
          </p>
          <div className="mt-7 flex flex-wrap gap-2.5">
            {signupEnabled ? (
              <Link href="/register" className={buttonClass({ size: "lg" })}>
                Set up your chatbot <ArrowRight aria-hidden="true" />
              </Link>
            ) : (
              <Link href="/login" className={buttonClass({ size: "lg" })}>
                Log in
              </Link>
            )}
            <a href={demoBotId ? "#demo" : "#how"} className={buttonClass({ size: "lg", variant: "secondary" })}>
              {demoBotId ? "Try the live demo" : "See how it works"}
            </a>
          </div>
          {signupEnabled && <p className="mt-4 text-sm text-muted">You don&apos;t need a card to start.</p>}
        </div>
        <HeroScene />
      </section>

      <Section id="how" title="From web address to answers in three steps" tint>
        <ol className="grid gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="bg-surface p-5 sm:p-6">
              <span className="tnum font-display text-2xl font-semibold text-primary-text">{index + 1}</span>
              <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
              <p className="mt-1.5 text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        title="What a day looks like"
        intro="An example shop. Most questions never reach you. The ones that should, do."
      >
        <ol className="border-y border-line">
          {DAY.map((entry) => (
            <li
              key={entry.time}
              className="grid gap-x-8 gap-y-1.5 border-b border-line py-4 last:border-0 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1.1fr)_9.5rem] sm:items-baseline"
            >
              <span className="tnum text-sm text-subtle">{entry.time}</span>
              <span className="font-semibold">{entry.question}</span>
              <span className="text-muted">{entry.result}</span>
              <span className="sm:justify-self-end">{entry.status}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="features" title="Made for owners, not for support departments" tint>
        <dl className="grid gap-x-12 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <div key={feature.title}>
              <dt className="font-display text-lg font-semibold">{feature.title}</dt>
              <dd className="mt-1.5 text-muted">{feature.text}</dd>
            </div>
          ))}
        </dl>
      </Section>

      {demoBotId && (
        <Section
          id="demo"
          title="Ask it something"
          split
          intro={`This is a real chatbot, set up the same way yours would be, with information about ${name}. It is the same chat your visitors would get.`}
        >
          <LiveDemo botId={demoBotId} buttonClassName={buttonClass({ size: "lg" })} />
        </Section>
      )}

      {pricing && (
        <Section id="pricing" title="One price a month, no surprise bill" intro={PRICING_NOTE} tint={Boolean(demoBotId)}>
          <div className="grid gap-4 md:grid-cols-3">
            {PLANS.map((plan) => (
              <div
                key={plan.id}
                className={cn(
                  "flex flex-col rounded-lg border bg-surface p-5 sm:p-6",
                  plan.recommended ? "border-primary-text inset-ring inset-ring-primary-text" : "border-line",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold">{plan.name}</h3>
                  {plan.recommended && <Badge tone="primary">Fits most shops</Badge>}
                </div>
                <p className="text-sm text-muted">{plan.audience}</p>
                <p className="mt-4">
                  <span className="font-display text-3xl font-semibold tracking-tight">{plan.price}</span>
                  <span className="text-muted"> a month</span>
                </p>
                <p className="tnum mt-1 text-sm font-semibold">{formatNumber(plan.repliesPerMonth)} AI replies a month</p>
                <ul className="mt-5 mb-6 grid gap-2 text-sm">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex gap-2">
                      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary-text" />
                      {feature}
                    </li>
                  ))}
                </ul>
                {signupEnabled && (
                  <Link
                    href="/register"
                    className={buttonClass({ variant: plan.recommended ? "primary" : "secondary", className: "mt-auto" })}
                  >
                    Start free<span className="sr-only">, {plan.name} plan</span>
                  </Link>
                )}
              </div>
            ))}
          </div>
          <p className="mt-5 max-w-prose text-sm text-muted">
            One answer is one reply, however long it is. When a month&apos;s replies are used up, the chat takes messages
            for you instead of charging more.
          </p>
        </Section>
      )}

      <Section id="faq" split title="Questions owners ask" tint={!pricing || !demoBotId}>
        <div className="border-t border-line">
          {FAQ.map((item) => (
            <details key={item.question} className="group border-b border-line">
              <summary className="flex items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                {item.question}
                <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" />
              </summary>
              <p className="max-w-prose pb-5 text-muted">{item.answer}</p>
            </details>
          ))}
        </div>
        {supportEmail && (
          <p className="mt-6 text-muted">
            Something else? Write to{" "}
            <a href={`mailto:${supportEmail}`} className="font-semibold text-primary-text underline underline-offset-3">
              {supportEmail}
            </a>
          </p>
        )}
      </Section>
    </>
  );
}

interface SectionProps {
  id?: string;
  title: string;
  intro?: ReactNode;
  tint?: boolean;
  /** Puts the heading beside the content on wide screens. */
  split?: boolean;
  children: ReactNode;
}

function Section({ id, title, intro, tint, split, children }: SectionProps) {
  return (
    <section id={id} className={cn("border-t border-line", tint && "bg-surface")}>
      <div
        className={cn(
          "mx-auto grid max-w-6xl gap-x-12 gap-y-8 px-4 py-14 sm:gap-y-10 sm:px-6 sm:py-20",
          split && "lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]",
        )}
      >
        <div>
          <h2 className="max-w-2xl text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
          {intro && <p className="mt-3 max-w-prose text-muted">{intro}</p>}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

const STEPS = [
  {
    title: "Enter your web address",
    text: "It reads your public pages and tells you what it found. No website? Upload a price list or type a few answers.",
  },
  {
    title: "Ask it a few questions",
    text: "Try what your customers ask. Every answer names the page or file behind it. Correct anything by typing the right answer.",
  },
  {
    title: "Paste one line of code",
    text: "It works on WordPress, Shopify, Wix, Webflow and plain websites. We tell you as soon as we see it live.",
  },
];

const DAY = [
  {
    time: "07:52",
    question: "“Are you open today?”",
    result: "Answered from your contact page.",
    status: <StatusPill kind="conversation" status="bot" />,
  },
  {
    time: "11:20",
    question: "“My order arrived with a torn border.”",
    result: "Apologised, took the order number and opened ticket T-1042 for you.",
    status: <Badge tone="info">Ticket opened</Badge>,
  },
  {
    time: "15:05",
    question: "“I need 40 pieces for a wedding.”",
    result: "Saved the phone number and asked you to step in. You reply from your inbox, in the same chat.",
    status: <StatusPill kind="conversation" status="waiting" />,
  },
  {
    time: "22:41",
    question: "“Do you teach block printing?”",
    result: "Said it doesn't know. The question is on your list, so you can answer it once for everyone.",
    status: <Badge>Added to your list</Badge>,
  },
];

const FEATURES = [
  {
    title: "Answers with proof",
    text: "Numbers in each answer lead to the page or file it came from, for you and for your visitors.",
  },
  {
    title: "Says when it doesn't know",
    text: "No guessing about prices or policies. It offers to take a message, and you see what was asked.",
  },
  {
    title: "Hands over to you",
    text: "A visitor asks for a person, you get an alert and continue the same conversation from your inbox.",
  },
  {
    title: "Leads and tickets in one place",
    text: "Contact details and problems are saved with the chat they came from. Add notes, assign them and export to a spreadsheet.",
  },
  {
    title: "Stays up to date",
    text: "It can read your website again every day or week, so a new price on your page becomes a new answer.",
  },
  {
    title: "Your team, your rules",
    text: "Invite people to answer chats without giving them your settings. Export or delete a visitor's data when they ask.",
  },
];

const FAQ = [
  {
    question: "Do I need to know how to code?",
    answer:
      "No. You paste one line into your website once. We show the steps for common website builders, and you can email the line to whoever looks after your site.",
  },
  {
    question: "What if it gives a wrong answer?",
    answer:
      "Each answer shows its source, so you can see why it said something. Type the right answer once and it will use yours from then on. Like any AI, it can still make mistakes, so check it with your own questions before you go live.",
  },
  {
    question: "What can it learn from?",
    answer: "Public pages of your website, PDF, Word and text files, and questions and answers you type yourself.",
  },
  {
    question: "Does it only work in English?",
    answer: "It is built to reply in the language your visitor writes in. Try it with your own customers' languages before you go live.",
  },
  {
    question: "Will it slow down my website?",
    answer: "It loads after your page and is a small file, so your page appears first.",
  },
  {
    question: "Who can see my files and chats?",
    answer:
      "Only people you invite to your workspace. Visitors see answers and short quotes from your content, never the files themselves.",
  },
];
