import { prisma } from "@/lib/db";
import { toLatinDigits } from "@/lib/format";
import type { Prisma } from "@/lib/generated/prisma";
import {
  USERS_DEFAULT_PER_PAGE,
  USERS_PER_PAGE_OPTIONS,
} from "@/lib/admin-users-paging";

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  role: "CUSTOMER" | "ADMIN" | "SUBADMIN";
  createdAt: string | Date;
};

export type AdminUsersPage = {
  users: AdminUserRow[];
  /** How many users match the search (all users when there is none). */
  totalCount: number;
  totalPages: number;
  page: number;
  perPage: number;
  /** The search as it was applied (trimmed), "" when there is none. */
  search: string;
};

/** The two spellings of ی / ک that Persian keyboards and phones produce. */
const toPersianLetters = (s: string) => s.replace(/ي/g, "ی").replace(/ك/g, "ک");
const toArabicLetters = (s: string) => s.replace(/ی/g, "ي").replace(/ک/g, "ك");

/**
 * Matches by name, email or mobile number. Digits may be Persian or Latin; a
 * number may be typed with or without its leading 0 (they are stored as
 * +98912…); and a name matches whichever way its ی / ک was typed.
 */
function searchWhere(search: string): Prisma.UserWhereInput {
  if (!search) return {};
  const q = toLatinDigits(search);
  const names = [...new Set([q, toPersianLetters(q), toArabicLetters(q)])];

  const digits = q.replace(/\D/g, "");
  const phone = digits.length >= 3 ? digits.replace(/^0+/, "") : "";

  return {
    OR: [
      ...names.map((n) => ({ name: { contains: n } })),
      { email: { contains: q } },
      ...(phone ? [{ phoneNumber: { contains: phone } }] : []),
    ],
  };
}

export async function getUsersPage(params: {
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<AdminUsersPage> {
  const search = (params.search ?? "").trim().slice(0, 60);
  // Only the sizes the picker offers; anything else in the URL falls back to the default.
  const perPage = (USERS_PER_PAGE_OPTIONS as readonly number[]).includes(
    params.perPage ?? NaN,
  )
    ? (params.perPage as number)
    : USERS_DEFAULT_PER_PAGE;

  const where = searchWhere(search);
  const totalCount = await prisma.user.count({ where });
  const totalPages = Math.max(1, Math.ceil(totalCount / perPage));
  // A search can leave fewer pages than the one asked for: land on the last real one.
  const requested =
    Number.isInteger(params.page) && (params.page as number) > 0
      ? (params.page as number)
      : 1;
  const page = Math.min(requested, totalPages);

  const users = (await prisma.user.findMany({
    where,
    // id as the tie-breaker keeps the order stable between pages.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * perPage,
    take: perPage,
    select: {
      id: true,
      name: true,
      email: true,
      phoneNumber: true,
      role: true,
      createdAt: true,
    },
  })) as AdminUserRow[];

  return { users, totalCount, totalPages, page, perPage, search };
}
