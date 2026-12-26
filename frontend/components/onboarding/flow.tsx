"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { useLogout } from "@/components/app/session";
import { BrandLogo } from "@/components/brand";
import { ThemeMenu } from "@/components/theme-menu";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/utils";
import type { Session } from "@/types";
import { BusinessStep } from "./business-step";
import { InstallStep } from "./install-step";
import { KnowledgeStep } from "./knowledge-step";
import { LookStep } from "./look-step";
import { parseStep, savedStep, saveStep, STEPS, type StepId } from "./steps";
import { TestStep } from "./test-step";

/** First-time setup. The step lives in the address, so refresh and Back both work. */
export function OnboardingFlow() {
  const router = useRouter();
  const asked = parseStep(useSearchParams().get("step"));
  const { data, error, mutate, reload } = useApi<Session>("/auth/me", { revalidateOnFocus: false });
  const logout = useLogout();
  const heading = useRef<HTMLDivElement>(null);

  const go = useCallback((step: StepId) => {
    saveStep(step);
    router.push(`/onboarding?step=${step}`);
  }, [router]);

  const workspace = data?.workspace ?? null;
  const step: StepId | null = !data ? null : workspace ? asked : "business";

  // Coming back later without a step in the address: continue where they stopped.
  useEffect(() => {
    if (workspace && !asked) router.replace(`/onboarding?step=${savedStep() ?? "knowledge"}`);
  }, [workspace, asked, router]);

  const previous = useRef<StepId | null>(null);
  useEffect(() => {
    if (step && previous.current && previous.current !== step) {
      window.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    }
    previous.current = step;
  }, [step]);

  const finish = () => {
    saveStep(null);
    router.push("/overview");
  };

  let content: ReactNode;
  if (error && error.code !== "session_expired") content = <ErrorState error={error} onRetry={reload} />;
  else if (!step) {
    content = (
      <div role="status" className="grid gap-4">
        <span className="sr-only">Loading</span>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="w-1/2" />
        <Skeleton className="mt-4 h-48 w-full rounded-lg" />
      </div>
    );
  } else if (step === "business") {
    content = (
      <BusinessStep
        workspace={workspace}
        onDone={async () => {
          await mutate();
          go("knowledge");
        }}
      />
    );
  } else if (step === "knowledge") content = <KnowledgeStep onNext={() => go("look")} />;
  else if (step === "look") content = <LookStep onNext={() => go("test")} />;
  else if (step === "test") content = <TestStep onNext={() => go("install")} onAddKnowledge={() => go("knowledge")} />;
  else content = <InstallStep onFinish={finish} />;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-4 sm:px-8">
        {workspace ? (
          <Link href="/overview" className="flex min-w-0">
            <BrandLogo />
          </Link>
        ) : (
          <BrandLogo />
        )}
        <div className="flex shrink-0 items-center gap-1">
          <ThemeMenu />
          {workspace ? (
            <ButtonLink href="/overview" variant="ghost" size="sm">
              Finish later
            </ButtonLink>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => void logout()}>
              Log out
            </Button>
          )}
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-6xl flex-1 content-start gap-x-12 gap-y-6 px-4 py-6 sm:px-8 lg:grid-cols-[12rem_minmax(0,1fr)] lg:py-12">
        <Progress current={step ?? "business"} canJump={workspace !== null} onJump={go} />
        <main ref={heading} tabIndex={-1} className="min-w-0 outline-none">
          {content}
        </main>
      </div>
    </div>
  );
}

function Progress({ current, canJump, onJump }: { current: StepId; canJump: boolean; onJump: (step: StepId) => void }) {
  const index = STEPS.findIndex((step) => step.id === current);
  return (
    <nav aria-label="Setup steps">
      <div className="lg:hidden">
        <p className="text-sm">
          <span className="font-semibold">{STEPS[index].label}</span>
          <span className="tnum text-muted">
            {" "}
            (step {index + 1} of {STEPS.length})
          </span>
        </p>
        <div aria-hidden="true" className="mt-2 grid grid-cols-5 gap-1">
          {STEPS.map((step, position) => (
            <span key={step.id} className={cn("h-1 rounded-full", position <= index ? "bg-primary-text" : "bg-line")} />
          ))}
        </div>
      </div>
      <ol className="grid gap-1 max-lg:hidden">
        {STEPS.map((step, position) => {
          const done = position < index;
          const active = position === index;
          const row = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "tnum grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold",
                  done && "border-primary-text bg-primary-text text-surface",
                  active && "border-primary-text text-primary-text",
                  !done && !active && "border-line-strong/60 text-subtle",
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} /> : position + 1}
              </span>
              {step.label}
              {done && <span className="sr-only">(done)</span>}
            </>
          );
          const className = cn(
            "flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm",
            active ? "font-semibold text-ink" : "text-muted",
          );
          return (
            <li key={step.id} aria-current={active ? "step" : undefined}>
              {canJump && !active ? (
                <button type="button" onClick={() => onJump(step.id)} className={cn(className, "hover:bg-hover hover:text-ink")}>
                  {row}
                </button>
              ) : (
                <span className={className}>{row}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
