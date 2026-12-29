"use client";

import { useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";

import { useRouteTransition } from "@/components/shared/route-transition-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Search box for the users table: by name, email or mobile number. */
export function UsersFilters() {
  const { push } = useRouteTransition();
  const searchParams = useSearchParams();
  const applied = searchParams.get("search") ?? "";

  function go(search: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (search) params.set("search", search);
    else params.delete("search");
    // A new search can have fewer results than the page you were on.
    params.delete("page");
    const qs = params.toString();
    push(qs ? `/admin/users?${qs}` : "/admin/users");
  }

  return (
    <form
      // Keyed by the applied search: when the URL changes (clear, back/forward) the box starts over from it.
      key={applied}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const value = new FormData(e.currentTarget).get("search");
        go(typeof value === "string" ? value.trim() : "");
      }}
      className="flex flex-col gap-3 rounded-lg border border-border p-4 md:flex-row"
    >
      <div className="relative flex-1">
        <Search className="absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          name="search"
          defaultValue={applied}
          placeholder="جستجو با نام، ایمیل یا شماره موبایل..."
          aria-label="جستجوی کاربران"
          className="pe-10"
        />
      </div>
      <Button variant="accent" type="submit">
        جستجو
      </Button>
      {applied && (
        <Button type="button" variant="outline" onClick={() => go("")}>
          <X className="size-4" />
          پاک کردن جستجو
        </Button>
      )}
    </form>
  );
}
