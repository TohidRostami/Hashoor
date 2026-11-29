import type { DBAdapter, Where } from "better-auth";

/**
 * Database-backed throttling, built on Better Auth's own `verification`
 * table — so it needs NO schema change and NO migration, and it survives
 * restarts. Every row is namespaced with the identifier prefix "hashor:"
 * so it can never collide with Better Auth's own OTP rows.
 *
 * Algorithm ("insert, then count"): every attempt first INSERTS its own
 * row, then counts the rows inside each window. Because each attempt
 * counts all rows inserted before its own, at most `max` attempts can ever
 * pass a window — even when many requests arrive simultaneously (a plain
 * "count, then insert" would let a burst of parallel requests all see
 * count = 0 and all pass).
 */

export type Rule = { windowSec: number; max: number };

export type ThrottleResult =
  | { ok: true }
  | { ok: false; retryAfterSec: number; rule: Rule };

type Store = Pick<DBAdapter, "create" | "count" | "delete" | "deleteMany" | "findMany">;

const PREFIX = "hashor:";
const MODEL = "verification";

function idWhere(identifier: string, since: Date): Where[] {
  return [
    { field: "identifier", value: identifier },
    { field: "createdAt", operator: "gt", value: since },
  ];
}

export async function consume(
  store: Store,
  key: string,
  rules: Rule[],
  options: {
    /**
     * true  → a REJECTED attempt does not count (used for per-phone SMS caps,
     *         so an attacker hammering a victim's number can't extend the
     *         victim's lock-out);
     * false → rejected attempts keep counting (used for per-IP caps, so
     *         hammering makes the block longer).
     */
    giveBackOnReject: boolean;
    now?: number;
  },
): Promise<ThrottleResult> {
  const now = options.now ?? Date.now();
  const identifier = `${PREFIX}${key}`;
  const longest = Math.max(...rules.map((r) => r.windowSec));

  const row = await store.create<Record<string, unknown>, { id: string }>({
    model: MODEL,
    data: {
      identifier,
      value: "1",
      createdAt: new Date(now),
      updatedAt: new Date(now),
      // Kept a little past the longest window; purgeExpired() removes it.
      expiresAt: new Date(now + longest * 1000 + 60_000),
    },
  });

  for (const rule of rules) {
    const since = new Date(now - rule.windowSec * 1000);
    const n = await store.count({ model: MODEL, where: idWhere(identifier, since) });
    if (n > rule.max) {
      const [oldest] = await store.findMany<{ createdAt: Date | string }>({
        model: MODEL,
        where: idWhere(identifier, since),
        sortBy: { field: "createdAt", direction: "asc" },
        limit: 1,
      });
      if (options.giveBackOnReject) {
        await store.delete({ model: MODEL, where: [{ field: "id", value: row.id }] });
      }
      const oldestAt = oldest ? new Date(oldest.createdAt).getTime() : now;
      const retryAfterSec = Math.max(1, Math.ceil((oldestAt + rule.windowSec * 1000 - now) / 1000));
      return { ok: false, retryAfterSec, rule };
    }
  }
  return { ok: true };
}

/** Number of attempts recorded for `key` inside the window (no insert). */
export async function peekCount(
  store: Pick<DBAdapter, "count">,
  key: string,
  windowSec: number,
  now = Date.now(),
): Promise<number> {
  return store.count({
    model: MODEL,
    where: idWhere(`${PREFIX}${key}`, new Date(now - windowSec * 1000)),
  });
}

let lastPurge = 0;
/** Removes expired throttle rows. Cheap; runs at most once a minute per process. */
export async function purgeExpired(
  store: Pick<DBAdapter, "deleteMany">,
  now = Date.now(),
): Promise<void> {
  if (now - lastPurge < 60_000) return;
  lastPurge = now;
  await store.deleteMany({
    model: MODEL,
    where: [
      { field: "identifier", operator: "starts_with", value: PREFIX },
      { field: "expiresAt", operator: "lt", value: new Date(now) },
    ],
  });
}

/** Test helper. */
export function _resetPurgeClock(): void {
  lastPurge = 0;
}
