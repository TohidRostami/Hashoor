import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { RoleSelect } from "@/components/admin/role-select";
import { UsersFilters } from "@/components/admin/users-filters";
import { AdminUsersPagination } from "@/components/admin/users-pagination";
import { AdminUsersPerPageSelect } from "@/components/admin/users-per-page-select";
import { USERS_DEFAULT_PER_PAGE } from "@/lib/admin-users-paging";
import { requireAdmin } from "@/lib/require-admin";
import { getUsersPage } from "@/lib/queries/admin-users";
import { formatJalali } from "@/lib/date";
import { toPersianDigits } from "@/lib/format";

export const metadata: Metadata = { title: "کاربران | پنل مدیریت" };

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "ادمین",
  SUBADMIN: "ساب‌ادمین",
  CUSTOMER: "مشتری",
};

const ROLE_BADGE_VARIANT: Record<string, "accent" | "outline" | "default"> = {
  ADMIN: "accent",
  SUBADMIN: "default",
  CUSTOMER: "outline",
};

type SearchParams = Promise<{
  search?: string;
  page?: string;
  perPage?: string;
}>;

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  // Users management is ADMIN-only. The layout now also lets subAdmin
  // into /admin/* in general, so this page re-checks the stricter rule
  // itself rather than relying only on the layout never changing.
  const session = await requireAdmin();

  const params = await searchParams;
  const { users, totalCount, totalPages, page, perPage, search } =
    await getUsersPage({
      search: params.search,
      page: Number(params.page) || 1,
      perPage: Number(params.perPage) || undefined,
    });

  // Pagination links keep the search and the page size.
  const currentParams = new URLSearchParams();
  if (search) currentParams.set("search", search);
  if (perPage !== USERS_DEFAULT_PER_PAGE)
    currentParams.set("perPage", String(perPage));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">کاربران</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <span>{toPersianDigits(totalCount)}</span> کاربر
          {search && <> یافت شد</>}
        </p>
      </div>

      <UsersFilters />

      <div className="flex justify-end">
        <AdminUsersPerPageSelect value={perPage} />
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-center">نام</TableHead>
              <TableHead className="text-center">ایمیل / موبایل</TableHead>
              <TableHead className="text-center">نقش</TableHead>
              <TableHead className="text-center">تاریخ عضویت</TableHead>
              <TableHead className="text-center">عملیات</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={5}
                  className="py-16 text-center text-sm text-muted-foreground"
                >
                  {search
                    ? "کاربری با این مشخصات پیدا نشد."
                    : "هنوز کاربری ثبت‌نام نکرده است."}
                </TableCell>
              </TableRow>
            ) : (
              users.map((u) => {
                const isPlaceholderEmail = u.email.endsWith(
                  "@hashor-phone.local",
                );
                return (
                  <TableRow key={u.id}>
                    <TableCell className="text-center font-medium">
                      {u.name}
                    </TableCell>
                    <TableCell
                      className="text-center  text-muted-foreground"
                      dir="ltr"
                    >
                      {isPlaceholderEmail ? (u.phoneNumber ?? "—") : u.email}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant={ROLE_BADGE_VARIANT[u.role] ?? "outline"}>
                        {ROLE_LABELS[u.role] ?? u.role}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center text-muted-foreground">
                      {formatJalali(u.createdAt)}
                    </TableCell>
                    <TableCell className="pe-6 text-center">
                      <RoleSelect
                        userId={u.id}
                        role={u.role as "ADMIN" | "SUBADMIN" | "CUSTOMER"}
                        isCurrentUser={u.id === session.user.id}
                      />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <AdminUsersPagination
        currentPage={page}
        totalPages={totalPages}
        currentParams={currentParams}
      />
    </div>
  );
}
