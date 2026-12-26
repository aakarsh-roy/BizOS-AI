"use client";

import { useEffect, useRef, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/api";
import { AuthHeading } from "./auth-heading";

export function VerifyEmail({ token }: { token: string | null }) {
  const [state, setState] = useState<{ status: "checking" | "done" | "failed"; message?: string }>(
    token ? { status: "checking" } : { status: "failed", message: "This link is incomplete. Open it from the email again." },
  );
  const sent = useRef(false);

  useEffect(() => {
    // The link works once, so it must not be sent twice.
    if (!token || sent.current) return;
    sent.current = true;
    api
      .post("/auth/verify-email", { token }, { redirectToLogin: false })
      .then(() => setState({ status: "done" }))
      .catch((error: unknown) => setState({ status: "failed", message: errorMessage(error) }));
  }, [token]);

  return (
    <div aria-live="polite">
      {state.status === "checking" && (
        <p className="flex items-center gap-2.5 text-muted">
          <Spinner /> Confirming your email address
        </p>
      )}
      {state.status === "done" && (
        <>
          <AuthHeading title="Your email is confirmed">
            <p>We can now email you when a visitor needs you or leaves their details.</p>
          </AuthHeading>
          <ButtonLink href="/overview">Go to your workspace</ButtonLink>
        </>
      )}
      {state.status === "failed" && (
        <>
          <AuthHeading title="We couldn't confirm your email">
            <p>{state.message}</p>
            <p className="mt-2">Open your workspace to send yourself a new link.</p>
          </AuthHeading>
          <ButtonLink href="/overview">Go to your workspace</ButtonLink>
        </>
      )}
    </div>
  );
}
