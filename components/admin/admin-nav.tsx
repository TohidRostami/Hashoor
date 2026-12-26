"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  FolderTree,
  ShoppingBag,
  Tag,
  Users,
  Settings,
  ExternalLink,
  Store,
  PanelRightClose,
  PanelRightOpen,
  type LucideIcon,
} from "lucide-react";

import { WhiteLogo } from "@/components/shared/logo";
import { cn } from "@/lib/utils";
import { ADMIN_NAV_COOKIE, type AdminNavMode } from "@/lib/admin-nav-pref";

const NAV = [
  { href: "/admin", label: "داشبورد", icon: LayoutDashboard, exact: true },
  { href: "/admin/products", label: "محصولات", icon: Package },
  { href: "/admin/categories", label: "دسته‌بندی‌ها", icon: FolderTree },
  { href: "/admin/pos", label: "خرید حضوری", icon: Store },
  { href: "/admin/orders", label: "سفارش‌ها", icon: ShoppingBag },
  { href: "/admin/discounts", label: "کدهای تخفیف", icon: Tag },
  { href: "/admin/users", label: "کاربران", icon: Users },
  { href: "/admin/settings", label: "تنظیمات", icon: Settings },
];

// The only sections subAdmin may see — kept as a lookup set rather than
// splitting NAV in two, so NAV above stays the single source of truth
// for order/icons/labels. This is a UI-only convenience: the *real*
// enforcement is requireAdmin()/requireAdminOrSubAdmin() on each page
// and action — hiding a link never substitutes for that.
const SUBADMIN_ALLOWED_HREFS = new Set([
  "/admin",
  "/admin/products",
  "/admin/categories",
  "/admin/pos",
]);

/*
 * Menu widths.
 *
 *   expanded  → exactly the menu as it always was (w-64, icon + label).
 *   collapsed → a narrow rail (w-[4.5rem]) with only the icons; the name of an
 *               item shows in a small tooltip on hover / keyboard focus.
 *   auto      → no choice saved yet: rail below the `lg` breakpoint (tablet),
 *               full menu from `lg` up (desktop).
 *
 * Tailwind only sees class names written out in full, so each mode spells its
 * classes out instead of building them from pieces.
 */
const TIP =
  "pointer-events-none absolute start-full top-1/2 z-50 ms-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-primary px-2.5 py-1.5 text-xs text-primary-foreground opacity-0 shadow-md transition-opacity group-hover/item:opacity-100 group-focus-visible/item:opacity-100";

const STYLES: Record<
  AdminNavMode,
  {
    aside: string;
    header: string;
    fullLogo: string;
    mark: string;
    link: string;
    icon: string;
    label: string;
    tip: string;
    openIcon: string;
    closeIcon: string;
  }
> = {
  expanded: {
    aside: "w-64",
    header: "justify-between px-5 py-5",
    fullLogo: "",
    mark: "hidden",
    link: "gap-3 px-3",
    icon: "size-4",
    label: "min-w-0 truncate",
    tip: "hidden",
    openIcon: "hidden",
    closeIcon: "",
  },
  collapsed: {
    aside: "w-[4.5rem]",
    header: "flex-col justify-center gap-3 px-0 py-4",
    fullLogo: "hidden",
    mark: "block",
    link: "justify-center px-0",
    icon: "size-5",
    label: "sr-only",
    tip: TIP,
    openIcon: "",
    closeIcon: "hidden",
  },
  auto: {
    aside: "w-[4.5rem] lg:w-64",
    header:
      "flex-col justify-center gap-3 px-0 py-4 lg:flex-row lg:justify-between lg:gap-0 lg:px-5 lg:py-5",
    fullLogo: "hidden lg:inline-flex",
    mark: "block lg:hidden",
    link: "justify-center px-0 lg:justify-start lg:gap-3 lg:px-3",
    icon: "size-5 lg:size-4",
    label: "sr-only lg:not-sr-only lg:min-w-0 lg:truncate",
    tip: TIP + " lg:hidden",
    openIcon: "lg:hidden",
    closeIcon: "hidden lg:block",
  },
};

function NavLink({
  href,
  label,
  icon: Icon,
  active,
  mode,
  onClick,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  mode: AdminNavMode;
  onClick?: () => void;
}) {
  const s = STYLES[mode];
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group/item relative flex items-center rounded-md py-2.5 text-sm transition-colors",
        s.link,
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "text-sidebar-foreground/65 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
      )}
    >
      <Icon className={cn("shrink-0", s.icon)} strokeWidth={1.6} />
      <span className={s.label}>{label}</span>
      <span aria-hidden="true" className={s.tip}>
        {label}
      </span>
    </Link>
  );
}

/**
 * The menu itself. Used in two places: inside the desktop/tablet side bar
 * (AdminSidebar below, which can collapse it) and inside the phone drawer
 * (always fully open — pass neither `mode` nor `onToggle`).
 */
export function AdminNav({
  onNavigate,
  role,
  mode = "expanded",
  onToggle,
}: {
  onNavigate?: () => void;
  role?: string;
  mode?: AdminNavMode;
  /** When given, a collapse / expand button is shown in the header. */
  onToggle?: () => void;
}) {
  const pathname = usePathname();
  const s = STYLES[mode];
  const visibleNav =
    role === "SUBADMIN"
      ? NAV.filter((item) => SUBADMIN_ALLOWED_HREFS.has(item.href))
      : NAV;

  return (
    <div className="flex h-full flex-col text-sidebar-foreground">
      <div className={cn("flex items-center overflow-hidden", s.header)}>
        <Link
          href="/admin"
          aria-label="داشبورد مدیریت"
          className="flex shrink-0 items-center [&_span]:text-sidebar-foreground"
        >
          <WhiteLogo className={s.fullLogo} />
          {/* The brand mark alone, for the narrow rail. logo.png is black, so it is turned white. */}
          <Image
            src="/logo.png"
            alt=""
            width={40}
            height={37}
            className={cn("h-9 w-auto brightness-0 invert", s.mark)}
          />
        </Link>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="جمع کردن یا باز کردن منو"
            title="جمع کردن یا باز کردن منو"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/65 transition-colors outline-none hover:bg-sidebar-accent/60 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <PanelRightOpen
              className={cn("size-5", s.openIcon)}
              strokeWidth={1.6}
            />
            <PanelRightClose
              className={cn("size-5", s.closeIcon)}
              strokeWidth={1.6}
            />
          </button>
        )}
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 px-3">
        {visibleNav.map((item) => (
          <NavLink
            key={item.href}
            href={item.href}
            label={item.label}
            icon={item.icon}
            mode={mode}
            onClick={onNavigate}
            active={
              item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href)
            }
          />
        ))}
      </nav>

      <div className="border-t border-sidebar-border px-3 py-4">
        <NavLink
          href="/"
          label="بازگشت به فروشگاه"
          icon={ExternalLink}
          mode={mode}
          active={false}
        />
      </div>
    </div>
  );
}

/**
 * The fixed side bar shown from tablet width (md) upward: a collapsible
 * AdminNav. Collapsed, it shrinks to an icon rail so tables get the room.
 * The choice is saved in a cookie that the admin layout reads on the server.
 */
export function AdminSidebar({
  role,
  initialMode,
}: {
  role?: string;
  initialMode: AdminNavMode;
}) {
  const [mode, setMode] = useState<AdminNavMode>(initialMode);

  function toggle() {
    // In "auto" the menu is collapsed below `lg` and open from `lg` up.
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    const isCollapsed = mode === "collapsed" || (mode === "auto" && !wide);
    const next: AdminNavMode = isCollapsed ? "expanded" : "collapsed";
    setMode(next);
    try {
      document.cookie =
        `${ADMIN_NAV_COOKIE}=${next}; path=/admin; max-age=31536000; samesite=lax` +
        (window.location.protocol === "https:" ? "; secure" : "");
    } catch {
      /* cookies blocked — the menu still works, it just won't be remembered */
    }
  }

  return (
    <aside
      className={cn(
        "hidden shrink-0 bg-sidebar transition-[width] duration-200 motion-reduce:transition-none md:sticky md:top-0 md:block md:h-screen print:hidden",
        STYLES[mode].aside,
      )}
    >
      <AdminNav role={role} mode={mode} onToggle={toggle} />
    </aside>
  );
}
