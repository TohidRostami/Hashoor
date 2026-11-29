"use client";

import { PhoneAuthForm } from "@/components/shop/phone-auth-form";

export function RegisterClient({ redirectTo }: { redirectTo?: string }) {
  return <PhoneAuthForm mode="register" redirectTo={redirectTo} />;
}
