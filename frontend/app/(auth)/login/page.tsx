import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { getPublicInfo } from "@/lib/public-info";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, expired, reset } = await searchParams;
  const { signupEnabled } = await getPublicInfo();
  return (
    <LoginForm
      next={typeof next === "string" ? next : undefined}
      notice={expired ? "expired" : reset ? "reset" : undefined}
      signupEnabled={signupEnabled}
    />
  );
}
