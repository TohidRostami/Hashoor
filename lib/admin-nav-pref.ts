/**
 * Remembers whether the admin side menu is collapsed. Kept in a cookie (not
 * localStorage) so the server can render the menu at the right width on the
 * first paint — no flash of the wide menu before it shrinks.
 *
 *   collapsed → icons only      expanded → icons + labels
 *   auto      → nobody chose yet: icons only on tablets, full menu on desktop
 */
export const ADMIN_NAV_COOKIE = "admin-nav";

export type AdminNavMode = "collapsed" | "expanded" | "auto";

export function parseAdminNavMode(value: string | undefined): AdminNavMode {
  return value === "collapsed" || value === "expanded" ? value : "auto";
}
