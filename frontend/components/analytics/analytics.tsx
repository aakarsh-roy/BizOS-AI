"use client";

import { BarChart3, MessageCircleQuestion } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";
import { useSession } from "@/components/app/session";
import { ExportButton } from "@/components/records/record-list";
import { Panel } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Stat, StatGroup } from "@/components/ui/stat";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { useNow } from "@/hooks/use-now";
import { useUrlState } from "@/hooks/use-url-state";
import { byPeriod, previousRate, rangeProblem, relativeChange, type Period } from "@/lib/analytics";
import { addDays, daysBetween, formatDay, todayIn } from "@/lib/days";
import { formatNumber, formatPercent, plural } from "@/lib/format";
import { day, oneOf } from "@/lib/url-state";
import { cn } from "@/lib/utils";
import type { Analytics as Data } from "@/types";
import { BusyHours } from "./busy-hours";
import type { CountKey } from "./count-chart";
import { UsageMeter } from "./usage-meter";

const CountChart = dynamic(() => import("./count-chart"), {
  ssr: false,
  loading: () => <Skeleton className="size-full" />,
});

const SPEC = { range: oneOf(["7", "90", "custom"]), from: day(), to: day() };
const RANGES = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "custom", label: "Custom" },
];

export function Analytics() {
  const { workspace, user } = useSession();
  const [state, setState] = useUrlState(SPEC);
  const today = todayIn(workspace.timezone, useNow(60_000));
  const range = state.range || "30";
  const custom = range === "custom";
  const from = custom ? state.from : addDays(today, 1 - Number(range));
  const to = custom ? state.to : today;
  const problem = custom ? rangeProblem(from, to, today) : undefined;
  const { data, error, isLoading, reload } = useApi<Data>(problem ? null : "/analytics", { params: { from, to } });

  return (
    <>
      <PageHeader
        title="Analytics"
        description="How well your chatbot is helping visitors."
        actions={!problem && <ExportButton path="/analytics/export.csv" filename={`analytics-${from}-to-${to}.csv`} params={{ from, to }} />}
      />
      <div className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-3">
        <SegmentedControl
          legend="Period"
          options={RANGES}
          value={range}
          onChange={(next) =>
            setState(next === "custom" ? { range: next, from, to } : { range: next === "30" ? "" : next, from: "", to: "" })
          }
        />
        {custom ? (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="From">
              <Input type="date" max={to || today} value={state.from} onChange={(event) => setState({ from: event.target.value })} />
            </Field>
            <Field label="To">
              <Input type="date" min={from || undefined} max={today} value={state.to} onChange={(event) => setState({ to: event.target.value })} />
            </Field>
          </div>
        ) : (
          <p className="pb-2 text-sm text-muted">
            {formatDay(from)} to {formatDay(to, { day: "numeric", month: "short", year: "numeric" })}
          </p>
        )}
        {problem && (
          <p role="alert" className="pb-2 text-sm text-danger">
            {problem}.
          </p>
        )}
      </div>

      {error && !data ? (
        <div className="rounded-lg border border-line bg-surface">
          <ErrorState error={error} onRetry={reload} />
        </div>
      ) : !data ? (
        problem ? null : <AnalyticsSkeleton />
      ) : (
        <div className={cn("grid gap-6", (isLoading || problem) && "opacity-60")} aria-busy={isLoading}>
          {data.summary.conversations === 0 && data.summary.leads === 0 && data.summary.tickets === 0 ? (
            <div className="rounded-lg border border-line bg-surface">
              <EmptyState icon={<BarChart3 />} title="No conversations in this period">
                Numbers appear here once visitors talk to your chatbot. Choose a longer period to look further back.
              </EmptyState>
            </div>
          ) : (
            <Report data={data} />
          )}
          <Panel title="AI usage this month" description="Always the current calendar month, whatever period is chosen above.">
            <UsageMeter usage={data.usage} />
            {user.role !== "agent" && data.usage.estimated_cost_usd !== null && (
              <dl className="mt-5 border-t border-line pt-4 text-sm">
                <dt className="font-semibold">Estimated AI cost</dt>
                <dd className="mt-0.5">
                  {data.usage.estimated_cost_usd > 0 ? (
                    <>
                      {data.usage.estimated_cost_usd < 0.01 ? "Less than $0.01" : `About $${data.usage.estimated_cost_usd.toFixed(2)}`}
                      <span className="mt-0.5 block text-muted">Worked out from the length of all answers. The bill of your AI provider is what counts.</span>
                    </>
                  ) : (
                    <span className="text-muted">Nothing so far. Built-in basic answers are free.</span>
                  )}
                </dd>
              </dl>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}

function Report({ data }: { data: Data }) {
  const { can } = useSession();
  const { summary: now, previous: before, daily, range } = data;
  const days = daysBetween(range.from, range.to);
  const period = `in the ${days === 1 ? "day" : `${days} days`} before`;
  const { unit, rows } = byPeriod(daily);
  const rate = (value: number | null) => (value === null ? <span className="text-lg text-muted">No data yet</span> : formatPercent(value));
  const votes = now.feedback_up + now.feedback_down;

  return (
    <>
      <section aria-label="Key numbers">
        <StatGroup>
          <Stat
            label="Conversations"
            value={formatNumber(now.conversations)}
            change={relativeChange(now.conversations, before.conversations)}
            hint={<Explain previous={`${formatNumber(before.conversations)} ${period}`}>Every chat a visitor started.</Explain>}
          />
          <Stat
            label="Solved by the chatbot"
            value={rate(now.resolution_rate)}
            hint={
              <Explain previous={previousRate(before.resolution_rate, period)}>
                Chats where the chatbot replied, nobody had to step in, no ticket was opened and its last answer was not &quot;I don&apos;t know&quot;.
              </Explain>
            }
          />
          <Stat
            label="Questions answered"
            value={rate(now.answer_rate)}
            hint={
              <Explain previous={previousRate(before.answer_rate, period)}>
                Questions for which the chatbot found an answer in your knowledge.
              </Explain>
            }
          />
          <Stat
            label="Passed to a person"
            value={rate(now.handoff_rate)}
            hint={
              <Explain previous={previousRate(before.handoff_rate, period)}>
                Chats where the visitor asked for a person or someone from your team took over.
              </Explain>
            }
          />
          <Stat
            label="Leads"
            value={formatNumber(now.leads)}
            change={relativeChange(now.leads, before.leads)}
            hint={<Explain previous={`${formatNumber(before.leads)} ${period}`}>New people in your leads, also those you added yourself.</Explain>}
          />
          <Stat
            label="Tickets"
            value={formatNumber(now.tickets)}
            change={relativeChange(now.tickets, before.tickets)}
            lowerIsBetter
            hint={<Explain previous={`${formatNumber(before.tickets)} ${period}`}>New tickets, also those you added yourself.</Explain>}
          />
          <Stat
            label="Messages per chat"
            value={now.avg_messages === null ? rate(null) : now.avg_messages.toFixed(1)}
            hint={
              <Explain previous={before.avg_messages === null ? `No data ${period}` : `${before.avg_messages.toFixed(1)} ${period}`}>
                The average over all chats, counting both sides.
              </Explain>
            }
          />
          <Stat
            label="Helpful answers"
            value={votes === 0 ? rate(null) : formatPercent(now.feedback_up / votes)}
            hint={
              <Explain previous={null}>
                {votes === 0
                  ? "Visitors can rate each answer with a thumb up or down."
                  : `${plural(now.feedback_up, "thumb", "thumbs")} up and ${formatNumber(now.feedback_down)} down from visitors who rated an answer.`}
              </Explain>
            }
          />
        </StatGroup>
      </section>

      <Panel title="Conversations over time" description={unit === "day" ? "Chats started each day." : "Chats started each week."}>
        <ChartWithTable rows={rows} unit={unit} name="conversations" noun={["conversation", "conversations"]} height={240} />
      </Panel>

      <section aria-label="Leads, tickets and handoffs" className="grid gap-6 lg:grid-cols-3">
        {(
          [
            ["leads", "Leads", ["lead", "leads"], now.leads],
            ["tickets", "Tickets", ["ticket", "tickets"], now.tickets],
            ["handoffs", "Passed to a person", ["chat passed to a person", "chats passed to a person"], daily.reduce((sum, row) => sum + row.handoffs, 0)],
          ] as const
        ).map(([name, title, noun, total]) => (
          <Panel key={name} title={title} description={`${formatNumber(total)} in this period`}>
            {total === 0 ? (
              <p className="text-sm text-muted">Nothing to show for this period.</p>
            ) : (
              <ChartWithTable rows={rows} unit={unit} name={name} noun={[...noun]} height={140} />
            )}
          </Panel>
        ))}
      </section>

      <Panel title="Busy hours" description="When visitors start a chat. Useful for deciding when someone should be at hand.">
        <BusyHours busy={data.busy_hours} timezone={range.timezone} />
      </Panel>

      <Panel title="Most asked questions" description="Questions that say the same in other words are counted together." flush>
        {data.top_questions.length === 0 ? (
          <EmptyState icon={<MessageCircleQuestion />} title="No questions yet">
            The questions visitors ask most often appear here.
          </EmptyState>
        ) : (
          <TopQuestions questions={data.top_questions} />
        )}
      </Panel>
      {can("edit_knowledge") && now.answer_rate !== null && now.answer_rate < 1 && (
        <p className="text-sm text-muted">
          Some questions had no answer in your knowledge.{" "}
          <Link href="/knowledge?tab=gaps" className="font-medium text-primary-text underline underline-offset-2">
            See them and add answers
          </Link>
        </p>
      )}
    </>
  );
}

function Explain({ previous, children }: { previous: string | null; children: ReactNode }) {
  return (
    <>
      {previous && <span className="block text-ink">{previous}</span>}
      <span className={cn("block", previous && "mt-1")}>{children}</span>
    </>
  );
}

interface ChartWithTableProps {
  rows: Period[];
  unit: "day" | "week";
  name: CountKey;
  noun: [string, string];
  height: number;
}

/** The chart for a quick look, and the same numbers as a table for everyone else. */
function ChartWithTable({ rows, unit, name, noun, height }: ChartWithTableProps) {
  const shown = rows.filter((row) => row[name] > 0);
  return (
    <>
      <div style={{ height }}>
        <CountChart rows={rows} name={name} noun={noun} height={height} />
      </div>
      <details className="mt-3 text-sm">
        <summary className="inline-flex min-h-6 items-center font-medium text-primary-text underline underline-offset-2">Show as a table</summary>
        <div tabIndex={0} role="region" aria-label={`Table of ${noun[1]}`} className="mt-2 max-h-64 overflow-y-auto rounded-md border border-line">
          <table className="w-full text-left">
            <caption className="sr-only">
              Number of {noun[1]} per {unit}. {unit === "day" ? "Days" : "Weeks"} with none are left out.
            </caption>
            <thead>
              <tr className="border-b border-line text-muted">
                <th scope="col" className="px-3 py-2 font-medium">
                  {unit === "day" ? "Day" : "Week"}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Number
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.date} className="border-b border-line last:border-0">
                  <th scope="row" className="px-3 py-1.5 font-normal">
                    {row.label}
                  </th>
                  <td className="px-3 py-1.5 text-right">{formatNumber(row[name])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function TopQuestions({ questions }: { questions: Data["top_questions"] }) {
  const most = questions[0].count;
  return (
    <ol>
      {questions.map(({ question, count }) => (
        <li key={question} className="border-b border-line px-4 py-3 text-sm last:border-0 sm:px-5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 break-words">{question}</span>
            <span className="tnum shrink-0 text-muted">{plural(count, "time")}</span>
          </div>
          <div aria-hidden="true" className="mt-1.5 h-1.5">
            <div className="h-full rounded-xs bg-chart-1" style={{ width: `${(count / most) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function AnalyticsSkeleton() {
  return (
    <div role="status" className="grid gap-6">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-64 w-full rounded-lg" />
      <Skeleton className="h-80 w-full rounded-lg" />
    </div>
  );
}
