import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { errorMessage, isLimit } from "@/lib/api";

/** A failed change, shown in place. When the plan is the reason, it offers the way to the plans. */
export function Problem({ error, message, limit = isLimit(error), className }: {
  error?: unknown;
  /** Used instead of `error` when only the text is known. */
  message?: string | null;
  limit?: boolean;
  className?: string;
}) {
  const text = message ?? (error ? errorMessage(error) : null);
  if (!text) return null;
  return (
    <Notice
      tone={limit ? "info" : "danger"}
      className={className}
      actions={
        limit && (
          <ButtonLink href="/settings/billing" size="sm" variant="secondary">
            See plans
          </ButtonLink>
        )
      }
    >
      {text}
    </Notice>
  );
}
