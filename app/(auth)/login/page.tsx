import type { Metadata } from "next";
import { LoginForm } from "@/components/shop/login-form";
import { safeRedirect } from "@/lib/security/redirect";

export const metadata: Metadata = {
  title: "ورود",
  robots: { index: false, follow: false },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const { redirect } = await searchParams;

  return (
    <>
      <h1 className="mb-6 text-center text-xl font-bold">ورود به هاشور</h1>
      <LoginForm redirectTo={safeRedirect(redirect)} />
    </>
  );
}
