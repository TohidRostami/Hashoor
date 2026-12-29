"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/require-admin";

/**
 * Managing the carriers customers can choose at checkout. Every action
 * re-checks that the caller is an admin (server actions are public
 * endpoints), validates on the server, and answers `{ error }` with a
 * message the page can show.
 *
 * Orders keep their own copy of the carrier's title, so none of this
 * changes what a past order shows.
 */

export type ShippingMethodInput = {
  title: string;
  description: string;
  isActive: boolean;
};

type Result = { success: true } | { error: string };

const TITLE_MAX = 40;
const DESCRIPTION_MAX = 120;

function clean(input: ShippingMethodInput):
  | { ok: true; title: string; description: string | null; isActive: boolean }
  | { ok: false; error: string } {
  if (typeof input?.title !== "string" || typeof input?.description !== "string")
    return { ok: false, error: "اطلاعات نامعتبر است." };
  // Collapse runs of spaces; a stray double space would make two "different" titles.
  const title = input.title.trim().replace(/\s+/g, " ");
  const description = input.description.trim().replace(/\s+/g, " ");
  if (title.length < 2) return { ok: false, error: "نام روش ارسال را وارد کنید." };
  if (title.length > TITLE_MAX)
    return { ok: false, error: `نام روش ارسال حداکثر ${TITLE_MAX} حرف باشد.` };
  if (description.length > DESCRIPTION_MAX)
    return {
      ok: false,
      error: `توضیح حداکثر ${DESCRIPTION_MAX} حرف باشد.`,
    };
  return {
    ok: true,
    title,
    description: description || null,
    isActive: input.isActive === true,
  };
}

// Checked by `code`, not `instanceof`: bundlers can load the Prisma runtime twice, which makes `instanceof` silently false.
const isDuplicate = (e: unknown) =>
  typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";

const DUPLICATE = "روش ارسالی با همین نام از قبل وجود دارد.";

function refresh() {
  revalidatePath("/admin/settings");
  revalidatePath("/checkout");
}

export async function createShippingMethod(
  input: ShippingMethodInput,
): Promise<Result> {
  await requireAdmin();
  const data = clean(input);
  if (!data.ok) return { error: data.error };

  const last = await prisma.shippingMethod.findFirst({
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  try {
    await prisma.shippingMethod.create({
      data: {
        title: data.title,
        description: data.description,
        isActive: data.isActive,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });
  } catch (e) {
    if (isDuplicate(e)) return { error: DUPLICATE };
    throw e;
  }
  refresh();
  return { success: true };
}

export async function updateShippingMethod(
  id: string,
  input: ShippingMethodInput,
): Promise<Result> {
  await requireAdmin();
  const data = clean(input);
  if (!data.ok) return { error: data.error };

  const current = await prisma.shippingMethod.findUnique({
    where: { id },
    select: { isActive: true },
  });
  if (!current) return { error: "این روش ارسال پیدا نشد؛ صفحه را تازه کنید." };

  // Switching the last active carrier off would leave customers nothing to choose.
  if (current.isActive && !data.isActive) {
    const others = await prisma.shippingMethod.count({
      where: { isActive: true, NOT: { id } },
    });
    if (others === 0)
      return {
        error:
          "حداقل یک روش ارسال باید فعال بماند. ابتدا روش دیگری را فعال یا اضافه کنید.",
      };
  }

  try {
    await prisma.shippingMethod.update({
      where: { id },
      data: {
        title: data.title,
        description: data.description,
        isActive: data.isActive,
      },
    });
  } catch (e) {
    if (isDuplicate(e)) return { error: DUPLICATE };
    throw e;
  }
  refresh();
  return { success: true };
}

export async function deleteShippingMethod(id: string): Promise<Result> {
  await requireAdmin();
  const current = await prisma.shippingMethod.findUnique({
    where: { id },
    select: { isActive: true },
  });
  if (!current) return { error: "این روش ارسال پیدا نشد؛ صفحه را تازه کنید." };

  if (current.isActive) {
    const others = await prisma.shippingMethod.count({
      where: { isActive: true, NOT: { id } },
    });
    if (others === 0)
      return {
        error:
          "حداقل یک روش ارسال باید فعال بماند. ابتدا روش دیگری را فعال یا اضافه کنید.",
      };
  }

  await prisma.shippingMethod.delete({ where: { id } });
  refresh();
  return { success: true };
}

/** Moves a carrier one place up or down in the list customers see. */
export async function moveShippingMethod(
  id: string,
  direction: "up" | "down",
): Promise<Result> {
  await requireAdmin();
  if (direction !== "up" && direction !== "down")
    return { error: "اطلاعات نامعتبر است." };

  await prisma.$transaction(async (tx) => {
    const all = await tx.shippingMethod.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    const from = all.findIndex((m) => m.id === id);
    const to = direction === "up" ? from - 1 : from + 1;
    if (from === -1 || to < 0 || to >= all.length) return;
    // Rewrite every position, so duplicate or gappy sortOrder values can't confuse the swap.
    const ids = all.map((m) => m.id);
    [ids[from], ids[to]] = [ids[to], ids[from]];
    for (const [i, methodId] of ids.entries()) {
      await tx.shippingMethod.update({
        where: { id: methodId },
        data: { sortOrder: i },
      });
    }
  });
  refresh();
  return { success: true };
}
