export type CategoryDTO = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  image: string | null;
  sortOrder: number;
};

export type ColorDTO = {
  id: string;
  name: string;
  hexValue: string | null;
  sortOrder: number;
};

export type ProductImageDTO = {
  id: string;
  url: string;
  alt: string | null;
  sortOrder: number;
  colorId: string | null;
};

export type ProductDTO = {
  id: string;
  slug: string;
  name: string;
  description: string;
  price: number;
  compareAtPrice: number | null;
  isNew: boolean;
  isFeatured: boolean;
  isPublished: boolean;
  metaTitle: string | null;
  metaDescription: string | null;
  inStock: boolean; // <-- new
  sku?: string | null;
  category: CategoryDTO;
  images: ProductImageDTO[];
  colors: ColorDTO[];
};

export type ProductVariantDTO = {
  id: string;
  // The size of this color — typed on the product form, not a shared list.
  sizeName: string | null;
  sizeNote: string | null; // optional note for the size guide
  colorId: string | null;
  color: ColorDTO | null;
  stock: number;
};

export type ProductDetailDTO = ProductDTO & {
  colors: ColorDTO[];
  variants: ProductVariantDTO[];
};
