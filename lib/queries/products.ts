import { cache } from "react";
import { prisma } from "@/lib/db";
import { toVariantDTO } from "@/lib/variant-size";
import type { CategoryDTO, ProductDTO, ProductDetailDTO } from "@/lib/types";
import {
  DEFAULT_PER_PAGE,
  PER_PAGE_OPTIONS,
  type SortOption,
} from "../product-constants";

export type { SortOption };

const ORDER_BY: Record<SortOption, Record<string, "asc" | "desc">> = {
  newest: { createdAt: "desc" },
  "price-asc": { price: "asc" },
  "price-desc": { price: "desc" },
  bestseller: { isFeatured: "desc" },
};

// cache(): the header, the page body and generateMetadata all ask for the
// same rows during one request — React runs the query once and shares it.
export const getCategories = cache(async (): Promise<CategoryDTO[]> => {
  const categories = await prisma.category.findMany({
    orderBy: { sortOrder: "asc" },
  });
  return categories as unknown as CategoryDTO[];
});

export const getCategoryBySlug = cache(
  async (slug: string): Promise<CategoryDTO | null> => {
    const category = await prisma.category.findUnique({ where: { slug } });
    return category as unknown as CategoryDTO | null;
  },
);

/** Published products in a category — used to keep empty categories out of the index. */
export const getCategoryProductCount = cache(
  async (slug: string): Promise<number> => {
    return prisma.product.count({
      where: { isPublished: true, category: { slug } },
    });
  },
);

export async function getFeaturedProducts(take = 4): Promise<ProductDTO[]> {
  const products = await prisma.product.findMany({
    where: { isPublished: true, isFeatured: true },
    include: { category: true, images: true, colors: true },
    orderBy: { createdAt: "desc" },
    take,
  });
  return products as unknown as ProductDTO[];
}

export type GetProductsOptions = {
  categorySlug?: string;
  sort?: SortOption;
  query?: string;
  page?: number;
  perPage?: number;
};

export type GetProductsResult = {
  products: ProductDTO[];
  totalCount: number;
  page: number;
  perPage: number;
  totalPages: number;
};

export { PER_PAGE_OPTIONS, DEFAULT_PER_PAGE } from "../product-constants";

export async function getProducts(
  options: GetProductsOptions = {},
): Promise<GetProductsResult> {
  const { categorySlug, sort = "newest", query } = options;
  // perPage only from the values the page offers — an arbitrary
  // ?perPage=100000 would otherwise be a heavy query and endless URL variants.
  const perPage = (PER_PAGE_OPTIONS as readonly number[]).includes(
    options.perPage ?? NaN,
  )
    ? (options.perPage as number)
    : DEFAULT_PER_PAGE;
  const page =
    options.page && options.page > 0 ? Math.floor(options.page) || 1 : 1;
  const trimmedQuery = query?.trim();

  const where = {
    isPublished: true,
    ...(categorySlug ? { category: { slug: categorySlug } } : {}),
    ...(trimmedQuery
      ? {
          OR: [
            { name: { contains: trimmedQuery } },
            { description: { contains: trimmedQuery } },
          ],
        }
      : {}),
  };

  const [products, totalCount] = await Promise.all([
    prisma.product.findMany({
      where,
      include: { category: true, images: true, colors: true },
      orderBy: ORDER_BY[sort],
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.product.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / perPage));

  return {
    products: products as unknown as ProductDTO[],
    totalCount,
    page: Math.min(page, totalPages),
    perPage,
    totalPages,
  };
}

export const getProductBySlug = cache(
  async (slug: string): Promise<ProductDetailDTO | null> => {
    const product = await prisma.product.findUnique({
      where: { slug, isPublished: true },
      include: {
        category: true,
        images: { orderBy: { sortOrder: "asc" } },
        colors: { orderBy: { sortOrder: "asc" } },
        variants: {
          // `size` is the legacy store-wide size — only a fallback for rows
          // the sizes migration has not copied yet (see lib/variant-size.ts).
          include: { size: true, color: true },
          orderBy: [
            { color: { sortOrder: "asc" } },
            { sortOrder: "asc" },
            { size: { sortOrder: "asc" } },
          ],
        },
      },
    });
    if (!product) return null;
    return {
      ...product,
      variants: product.variants.map(toVariantDTO),
    } as unknown as ProductDetailDTO;
  },
);

export async function getRelatedProducts(
  productId: string,
  categoryId: string,
  take = 4,
): Promise<ProductDTO[]> {
  const products = await prisma.product.findMany({
    where: {
      isPublished: true,
      categoryId,
      NOT: { id: productId },
    },
    include: { category: true, images: true },
    take,
  });
  return products as unknown as ProductDTO[];
}

export async function searchProducts(
  query: string,
  take = 8,
): Promise<ProductDTO[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const products = await prisma.product.findMany({
    where: {
      isPublished: true,
      OR: [
        { name: { contains: trimmed } },
        { description: { contains: trimmed } },
      ],
    },
    include: { category: true, images: true },
    take,
  });
  return products as unknown as ProductDTO[];
}
