"use client";

import { PhoneAuthForm } from "@/components/shop/phone-auth-form";

export function LoginForm({ redirectTo }: { redirectTo?: string }) {
  return <PhoneAuthForm mode="login" redirectTo={redirectTo} />;
}
