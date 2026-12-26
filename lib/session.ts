import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

/**
 * The signed-in session, or null. Wrapped in React's `cache`, so however many
 * server components / actions ask for it during one request, Better Auth is
 * only queried once.
 */
export const getSession = cache(async () =>
  auth.api.getSession({ headers: await headers() }),
);

/**
 * For pages that need a customer: returns the session, or sends the visitor to
 * the login page and brings them back to `returnTo` afterwards (which may carry
 * its own query string, e.g. "/checkout/result?order=…").
 */
export async function requireUser(returnTo: string) {
  const session = await getSession();
  if (!session) redirect(`/login?redirect=${encodeURIComponent(returnTo)}`);
  return session;
}
