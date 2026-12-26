import type { Metadata } from "next";
import { ProductForm } from "@/components/admin/product-form";
import { getAllCategories } from "@/lib/queries/admin-products";

export const metadata: Metadata = { title: "محصول جدید | پنل مدیریت" };

export default async function NewProductPage() {
  const categories = await getAllCategories();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">محصول جدید</h1>
      <ProductForm categories={categories} />
    </div>
  );
}
