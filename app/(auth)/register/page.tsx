import type { Metadata } from "next";
import { safeRedirect } from "@/lib/security/redirect";
import { RegisterClient } from "./register-client";

export const metadata: Metadata = {
  title: "ثبت‌نام",
  robots: { index: false, follow: false },
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const { redirect } = await searchParams;

  return (
    <>
      <h1 className="mb-6 text-center text-xl font-bold">ساخت حساب کاربری</h1>
      <RegisterClient redirectTo={safeRedirect(redirect)} />
    </>
  );
}
