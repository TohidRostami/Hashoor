/**
 * Page sizes of the admin users table. A plain module (no database import)
 * so the browser-side page-size picker can use it too.
 */
export const USERS_PER_PAGE_OPTIONS = [10, 25, 50, 100] as const;
export const USERS_DEFAULT_PER_PAGE = 10;
