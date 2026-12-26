"use client";

import { Check } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Problem } from "@/components/app/problem";
import { useSession } from "@/components/app/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Billing, BillingPlan } from "@/types";

export function BillingSettings() {
  const { data, error, reload } = useApi<Billing>("/billing");
  return (
    <>
      <PageHeader
        title="Billing"
        description={data?.enabled === false ? undefined : "Your plan and how much of it you use."}
        actions={data?.test_mode && <Badge tone="info">Test mode, no money is taken</Badge>}
      />
      {error && !data ? (
        <Card>
          <ErrorState error={error} onRetry={reload} />
        </Card>
      ) : !data ? (
        <Card>
          <SkeletonRows rows={4} />
        </Card>
      ) : data.enabled ? (
        <Plans billing={data} onChanged={reload} />
      ) : (
        <div className="grid gap-6">
          <Notice tone="success" title="Everything is included in your installation">
            There is no plan to choose and nothing to pay here.
          </Notice>
          <Panel title="Usage this month">
            <Usage usage={data.usage} />
          </Panel>
        </div>
      )}
    </>
  );
}

function Usage({ usage }: { usage: Billing["usage"] }) {
  const { ai_replies, limit, period_end } = usage;
  const share = limit ? Math.min(ai_replies / limit, 1) : 0;
  const nearly = limit !== null && share >= 0.8;
  return (
    <div className="grid gap-2.5 text-sm">
      <p className="tnum">
        <span className="font-display text-xl font-semibold">{formatNumber(ai_replies)}</span>{" "}
        <span className="text-muted">{limit ? `of ${formatNumber(limit)} AI replies` : "AI replies"}</span>
      </p>
      {limit !== null && (
        <div
          role="progressbar"
          aria-label="AI replies used"
          aria-valuenow={Math.round(share * 100)}
          className="h-2 overflow-hidden rounded-full bg-sunken"
        >
          <div className={cn("h-full rounded-full", share >= 1 ? "bg-danger-fill" : "bg-primary-text")} style={{ width: `${share * 100}%` }} />
        </div>
      )}
      <p className="text-muted">
        {share >= 1
          ? "All replies are used. The chatbot still takes messages and contact details, but no longer answers questions."
          : nearly
            ? "Almost used up. After that, the chatbot only takes messages and contact details."
            : limit === null && "No monthly limit."}{" "}
        Counting starts again on {formatDate(period_end)}.
      </p>
    </div>
  );
}

function Plans({ billing, onChanged }: { billing: Billing; onChanged: () => void }) {
  const { can, reload } = useSession();
  const toast = useToast();
  const owner = can("manage_billing");
  const paid = useSearchParams().get("paid") === "1";
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [cancelling, setCancelling] = useState(false);
  const current = billing.plans.find((plan) => plan.id === billing.plan);
  // Plans that are not for sale are missing from the list and only exist as full access.
  const currentName = current?.name ?? "Full access";
  const freeName = billing.plans.find((plan) => plan.id === "free")?.name ?? "Free";
  // Plans given by the operator have no payment behind them, so there is nothing to cancel.
  const subscribed = billing.plan !== "free" && billing.renews_at !== null;
  const ending = billing.cancel_at_period_end;

  // The payment service confirms a moment after the owner comes back.
  const waiting = paid && !subscribed;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(onChanged, 3000);
    const stop = setTimeout(() => clearInterval(timer), 60_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [onChanged, waiting]);

  // Other pages read the plan from the session.
  useEffect(() => reload(), [billing.plan, reload]);

  const choose = async (plan: string) => {
    setPending(plan);
    setFailure(null);
    try {
      const { url } = await api.post<{ url: string }>("/billing/checkout", { plan });
      window.location.assign(url);
    } catch (error) {
      setFailure(error);
      setPending(null);
    }
  };

  return (
    <div className="grid gap-6">
      {waiting && <Notice title="Thank you">We are waiting for the payment service to confirm. This page updates by itself.</Notice>}
      {paid && subscribed && !ending && (
        <Notice tone="success" title={`You are on the ${currentName} plan`}>
          Everything in it works from now on.
        </Notice>
      )}
      {billing.status === "past_due" && (
        <Notice tone="danger" title="The last payment did not go through">
          Your plan still works while we try again. Check your card or bank with the payment service.
        </Notice>
      )}

      <Panel
        title={`Your plan: ${currentName}`}
        description={
          !subscribed
            ? billing.plan === "free"
              ? undefined
              : "This plan was set up for you. No payment is connected to it."
            : ending
              ? `Cancelled. You keep it until ${formatDate(billing.renews_at!)}, then you move to ${freeName}.`
              : `${current?.price_label ?? ""}. Renews on ${formatDate(billing.renews_at!)}.`
        }
        actions={
          owner &&
          subscribed &&
          !ending && (
            <Button size="sm" variant="secondary" onClick={() => setCancelling(true)}>
              Cancel plan
            </Button>
          )
        }
      >
        <Usage usage={billing.usage} />
      </Panel>

      <section className="grid gap-3">
        <h2 className="text-base font-semibold">Plans</h2>
        {!owner && <p className="text-sm text-muted">Only the owner can change the plan.</p>}
        <Problem error={failure} />
        <ul className="grid gap-3 md:grid-cols-3">
          {billing.plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              current={plan.id === billing.plan}
              action={
                owner && plan.id !== "free" && plan.id !== billing.plan ? (
                  <Button
                    variant="secondary"
                    loading={pending === plan.id}
                    disabled={pending !== null}
                    onClick={() => void choose(plan.id)}
                    className="w-full"
                  >
                    Choose {plan.name}
                  </Button>
                ) : null
              }
            />
          ))}
        </ul>
        <p className="text-sm text-muted">Prices are without tax.</p>
      </section>

      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={`Cancel the ${currentName} plan?`}
        confirmLabel="Cancel plan"
        onConfirm={async () => {
          await api.post("/billing/cancel");
          toast.success("Your plan is cancelled");
          onChanged();
        }}
      >
        {billing.provider === "test"
          ? `In test mode you move to ${freeName} at once.`
          : `You keep everything until ${billing.renews_at ? formatDate(billing.renews_at) : "the end of the paid period"}, then you move to ${freeName}.`}{" "}
        Your knowledge, conversations and leads stay. With {freeName}, your chatbot answers fewer questions each month.
      </ConfirmDialog>
    </div>
  );
}

function PlanCard({ plan, current, action }: { plan: BillingPlan; current: boolean; action: ReactNode }) {
  return (
    <li className={cn("flex flex-col rounded-lg border bg-surface p-4", current ? "border-primary-text" : "border-line")}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{plan.name}</h3>
        {current && <Badge tone="primary">Your plan</Badge>}
      </div>
      <p className="mt-1 font-display text-lg font-semibold">{plan.price_label}</p>
      <ul className="mt-3 mb-4 grid flex-1 content-start gap-1.5 text-sm text-muted">
        {plan.features.map((feature) => (
          <li key={feature} className="flex gap-2">
            <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" /> {feature}
          </li>
        ))}
        <li className="flex gap-2">
          <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" /> {formatNumber(plan.sources)} knowledge items
        </li>
      </ul>
      {action}
    </li>
  );
}
