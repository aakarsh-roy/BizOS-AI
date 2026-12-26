"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Problem } from "@/components/app/problem";
import { NoAccess } from "@/components/app/no-access";
import { useSession } from "@/components/app/session";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import type { Billing } from "@/types";

/** Stands in for the payment page when the installation uses the test provider. */
export function TestCheckout() {
  const router = useRouter();
  const { can } = useSession();
  const asked = useSearchParams().get("plan");
  const { data, error, reload } = useApi<Billing>("/billing");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const plan = data?.provider === "test" ? data.plans.find((item) => item.id === asked && item.id !== "free") : undefined;

  const complete = async () => {
    setPending(true);
    setFailure(null);
    try {
      await api.post("/billing/test-complete", { plan: plan?.id });
      router.replace("/settings/billing?paid=1");
    } catch (error) {
      setFailure(error);
      setPending(false);
    }
  };

  return (
    <>
      <PageHeader title="Test checkout, no money is taken" />
      {!can("manage_billing") ? (
        <NoAccess>Only the owner can change the plan.</NoAccess>
      ) : error && !data ? (
        <Card>
          <ErrorState error={error} onRetry={reload} />
        </Card>
      ) : !data ? (
        <Card>
          <SkeletonRows rows={2} />
        </Card>
      ) : !plan ? (
        <Card>
          <EmptyState
            title="There is nothing to pay here"
            action={
              <ButtonLink href="/settings/billing" variant="secondary">
                Back to billing
              </ButtonLink>
            }
          >
            Choose a plan on the billing page first.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid max-w-lg gap-6">
          <Notice title="This page is only for trying things out">
            A real installation opens the payment service here. No card is needed and nothing is charged.
          </Notice>
          <Panel title={`${plan.name} plan`} description={plan.price_label}>
            <div className="grid gap-4">
              <Problem error={failure} />
              <div className="flex flex-wrap gap-2">
                <Button loading={pending} onClick={() => void complete()}>
                  Complete test payment
                </Button>
                <ButtonLink href="/settings/billing" variant="secondary">
                  Go back
                </ButtonLink>
              </div>
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
