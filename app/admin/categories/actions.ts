"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdminOrSubAdmin } from "@/lib/require-admin";
import { deleteFromArvan, keyFromUrl } from "@/lib/storage";
import { processAndUploadImage, type UploadOutcome } from "@/lib/image-upload";
import { toPersianDigits } from "@/lib/format";

export type CategoryFormInput = {
  title: string;
  slug: string;
  description: string;
  image: string | null;
  sortOrder: number;
};

function validate(input: CategoryFormInput): string | null {
  if (!input.title.trim()) return "عنوان دسته‌بندی را وارد کنید.";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(input.slug)) {
    return "اسلاگ فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط‌تیره باشد.";
  }
  return null;
}

export async function createCategory(input: CategoryFormInput) {
  await requireAdminOrSubAdmin();
  const error = validate(input);
  if (error) return { error };

  await prisma.category.create({ data: input });
  revalidatePath("/admin/categories");
  revalidatePath("/products");
  revalidatePath("/");
  return { success: true as const };
}

export async function updateCategory(id: string, input: CategoryFormInput) {
  await requireAdminOrSubAdmin();
  const error = validate(input);
  if (error) return { error };

  const existing = (await prisma.category.findUnique({ where: { id } })) as {
    image: string | null;
  } | null;
  if (existing?.image && existing.image !== input.image) {
    const key = keyFromUrl(existing.image);
    if (key) await deleteFromArvan(key).catch(() => {});
  }

  await prisma.category.update({ where: { id }, data: input });
  revalidatePath("/admin/categories");
  revalidatePath("/products");
  revalidatePath("/");
  return { success: true as const };
}

function categoryInUseMessage(title: string, count?: number, archived = 0) {
  const has =
    count === undefined ? "محصول دارد" : `${toPersianDigits(count)} محصول دارد`;
  let message = `دسته‌بندی «${title}» ${has} و حذف نمی‌شود. ابتدا محصولات آن را به دسته‌بندی دیگری منتقل کنید یا حذف کنید.`;
  if (archived > 0) {
    message += ` ${toPersianDigits(archived)} مورد از آن‌ها بایگانی‌شده است (سابقه‌ی سفارش دارد و حذف قطعی نمی‌شود)؛ آن‌ها را باید به دسته‌بندی دیگری منتقل کنید.`;
  }
  return message;
}

export async function deleteCategory(id: string) {
  await requireAdminOrSubAdmin();

  const existing = (await prisma.category.findUnique({ where: { id } })) as {
    title: string;
    image: string | null;
  } | null;
  if (!existing) {
    return { error: "این دسته‌بندی پیدا نشد؛ شاید قبلاً حذف شده است." };
  }

  // محصول به دسته‌بندی وابسته است (onDelete: Restrict)؛ تا وقتی محصولی در
  // آن هست حذفش ممکن نیست. قبل از هر کاری بررسی می‌کنیم تا خطای ۵۰۰ نگیریم.
  const productCount = await prisma.product.count({
    where: { categoryId: id },
  });
  if (productCount > 0) {
    // محصولِ «حذف‌شده»ای که سابقه‌ی سفارش دارد فقط بایگانی می‌شود و هنوز به
    // دسته وابسته است؛ جدا می‌شماریم تا پیام راه‌حل درست را بگوید.
    const archivedCount = await prisma.product.count({
      where: { categoryId: id, isArchived: true },
    });
    return {
      error: categoryInUseMessage(existing.title, productCount, archivedCount),
    };
  }

  try {
    await prisma.category.delete({ where: { id } });
  } catch (err) {
    // P2003: همزمان با حذف، محصولی به این دسته اضافه شده است
    if ((err as { code?: string }).code === "P2003") {
      return { error: categoryInUseMessage(existing.title) };
    }
    throw err;
  }

  // عکس را فقط بعد از حذف موفق دسته پاک می‌کنیم؛ اگر حذف شکست بخورد،
  // دسته با عکسی که دیگر وجود ندارد باقی نمی‌ماند.
  if (existing.image) {
    const key = keyFromUrl(existing.image);
    if (key) await deleteFromArvan(key).catch(() => {});
  }

  revalidatePath("/admin/categories");
  revalidatePath("/products");
  revalidatePath("/");
  return { success: true as const };
}

export async function uploadCategoryImage(
  formData: FormData,
): Promise<UploadOutcome> {
  await requireAdminOrSubAdmin();
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "فایلی انتخاب نشده است." };
  return processAndUploadImage(file, "categories");
}
