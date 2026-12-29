"use client";

import { useSearchParams } from "next/navigation";

import { useRouteTransition } from "@/components/shared/route-transition-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toPersianDigits } from "@/lib/format";
import {
  USERS_DEFAULT_PER_PAGE,
  USERS_PER_PAGE_OPTIONS,
} from "@/lib/admin-users-paging";

export function AdminUsersPerPageSelect({ value }: { value: number }) {
  const { push } = useRouteTransition();
  const searchParams = useSearchParams();

  function handleChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (Number(next) === USERS_DEFAULT_PER_PAGE) params.delete("perPage");
    else params.set("perPage", next);
    // The current page number may not exist once the page size changes.
    params.delete("page");
    const qs = params.toString();
    push(qs ? `/admin/users?${qs}` : "/admin/users");
  }

  return (
    <div className="flex items-center gap-2.5">
      <span className="shrink-0 text-sm text-muted-foreground">
        تعداد در صفحه:
      </span>
      <Select value={String(value)} onValueChange={handleChange}>
        <SelectTrigger
          size="sm"
          aria-label="تعداد کاربر در صفحه"
          className="w-20 text-right text-xs"
          dir="rtl"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {USERS_PER_PAGE_OPTIONS.map((n) => (
            <SelectItem
              key={n}
              value={String(n)}
              className="justify-end text-right text-xs"
            >
              <span>{toPersianDigits(n)}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
