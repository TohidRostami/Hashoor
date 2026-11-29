/**
 * Only same-site relative paths are ever followed after login. Blocks
 * open-redirects such as "//evil.example", "/\evil.example" or absolute URLs.
 */
export function safeRedirect(target: string | null | undefined): string {
  if (typeof target !== "string") return "/";
  if (target.length === 0 || target.length > 300) return "/";
  if (!/^\/(?![/\\])[^\s\\]*$/.test(target)) return "/";
  return target;
}
