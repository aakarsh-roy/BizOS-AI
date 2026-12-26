import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { ButtonLink } from "@/components/ui/button";

// The address holds a secret, so it is never passed on to another site.
export const metadata: Metadata = { title: "Set a new password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  if (typeof token === "string" && token) return <ResetPasswordForm token={token} />;
  return (
    <>
      <AuthHeading title="This link is incomplete">
        <p>Open the link from the email again, or ask for a new one.</p>
      </AuthHeading>
      <ButtonLink href="/forgot-password">Get a new link</ButtonLink>
    </>
  );
}
