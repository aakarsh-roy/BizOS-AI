import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { InviteForm } from "@/components/auth/invite-form";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Join your team", referrer: "no-referrer" };

export default async function InvitePage({ searchParams }: PageProps<"/invite">) {
  const { token } = await searchParams;
  if (typeof token === "string" && token) return <InviteForm token={token} />;
  return (
    <>
      <AuthHeading title="This link is incomplete">
        <p>Open the link from your invitation email again.</p>
      </AuthHeading>
      <ButtonLink href="/login" variant="secondary">
        Log in instead
      </ButtonLink>
    </>
  );
}
