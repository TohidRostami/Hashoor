import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { requireAdminOrSubAdmin } from "@/lib/require-admin";
import { AdminSidebar } from "@/components/admin/admin-nav";
import { ADMIN_NAV_COOKIE, parseAdminNavMode } from "@/lib/admin-nav-pref";
import { AdminMobileHeader } from "@/components/admin/admin-mobile-header";
import { RouteTransitionProvider } from "@/components/shared/route-transition-provider";

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await requireAdminOrSubAdmin();
  const role = (session.user as unknown as { role?: string }).role ?? "ADMIN";
  const navMode = parseAdminNavMode(
    (await cookies()).get(ADMIN_NAV_COOKIE)?.value,
  );

  return (
    <div className="flex min-h-screen print:block print:min-h-0">
      <AdminSidebar role={role} initialMode={navMode} />
      <div className="min-w-0 flex-1">
        <AdminMobileHeader role={role} />
        <main className="p-4 sm:p-6 lg:p-8 print:p-0">
          <RouteTransitionProvider>{children}</RouteTransitionProvider>
        </main>
      </div>
    </div>
  );
}
