import type { Metadata } from "next";
import { AuthHeading, TextLink } from "@/components/auth/auth-heading";
import { RegisterForm } from "@/components/auth/register-form";
import { getBrand } from "@/lib/brand";
import { getPublicInfo } from "@/lib/public-info";

export const metadata: Metadata = { title: "Create your account" };

export default async function RegisterPage() {
  const { signupEnabled } = await getPublicInfo();
  if (signupEnabled) return <RegisterForm />;

  const { supportEmail } = getBrand();
  return (
    <AuthHeading title="New accounts are by invitation">
      <p>
        Ask the owner of your workspace to invite you
        {supportEmail && (
          <>
            , or write to{" "}
            <a href={`mailto:${supportEmail}`} className="font-semibold text-primary-text underline">
              {supportEmail}
            </a>
          </>
        )}
        . Already have an account? <TextLink href="/login">Log in</TextLink>
      </p>
    </AuthHeading>
  );
}
