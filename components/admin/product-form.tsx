"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { HexColorPicker, HexColorInput } from "react-colorful";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { CategoryDTO, ProductDetailDTO } from "@/lib/types";
import {
  createProduct,
  updateProduct,
  uploadProductImage,
  type ProductFormInput,
  type ColorGroupInput,
} from "@/app/admin/products/actions";
import { MultiImageUploader } from "@/components/admin/multi-image-uploader";
import { slugify } from "@/lib/slug";
import { normalizeFa } from "@/lib/search";

// One size row of one color. `stock` stays a string while typing so the field
// can be emptied; it is turned into a number on submit.
type SizeRowState = {
  key: string; // client-side only, for React keys — not persisted
  name: string;
  note: string;
  stock: string;
};

type ColorGroupState = {
  key: string; // client-side only, for React keys — not persisted
  name: string;
  hexValue: string;
  images: string[];
  sizes: SizeRowState[]; // this color's own sizes — not shared with other colors/products
  sizeDraft: string; // text in the "add size" box
  sizeNotice: string | null; // message under the "add size" box
};

const MAX_SIZE_NAME_LENGTH = 30;

// "m" and "M", or "۴۲" and "42", count as the same size.
const sizeKey = (name: string) => normalizeFa(name).toLowerCase();

function newColorGroup(): ColorGroupState {
  return {
    key: crypto.randomUUID(),
    name: "",
    hexValue: "#000000",
    images: [],
    sizes: [],
    sizeDraft: "",
    sizeNotice: null,
  };
}

export function ProductForm({
  categories,
  product,
}: {
  categories: CategoryDTO[];
  product?: ProductDetailDTO;
}) {
  const router = useRouter();
  const isEdit = !!product;

  const [name, setName] = useState(product?.name ?? "");
  const [slug, setSlug] = useState(product?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(isEdit);
  const [categoryId, setCategoryId] = useState(
    product?.category.id ?? categories[0]?.id ?? "",
  );
  const [price, setPrice] = useState(product?.price?.toString() ?? "");
  const [compareAtPrice, setCompareAtPrice] = useState(
    product?.compareAtPrice?.toString() ?? "",
  );
  const [description, setDescription] = useState(product?.description ?? "");
  const [isPublished, setIsPublished] = useState(product?.isPublished ?? true);
  const [isFeatured, setIsFeatured] = useState(product?.isFeatured ?? false);
  const [isNew, setIsNew] = useState(product?.isNew ?? false);

  // Each color the product comes in — its own name/hex, its own sizes
  // (each with its stock), and its own photos.
  const [colorGroups, setColorGroups] = useState<ColorGroupState[]>(() => {
    if (!product) return [newColorGroup()];
    if (product.colors.length === 0) return [newColorGroup()];

    return product.colors.map((c) => {
      const sizes: SizeRowState[] = product.variants
        .filter((v) => v.colorId === c.id && v.sizeName)
        .map((v) => ({
          key: v.id,
          name: v.sizeName ?? "",
          note: v.sizeNote ?? "",
          stock: String(v.stock),
        }));
      const images = product.images
        .filter((img) => img.colorId === c.id)
        .map((img) => img.url);
      return {
        key: c.id,
        name: c.name,
        hexValue: c.hexValue ?? "#000000",
        images,
        sizes,
        sizeDraft: "",
        sizeNotice: null,
      };
    });
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleNameChange(value: string) {
    setName(value);
    if (!slugTouched) {
      const generated = slugify(value);
      setSlug(/[a-z0-9]/.test(generated) ? generated : "");
    }
  }

  function updateGroup(index: number, patch: Partial<ColorGroupState>) {
    setColorGroups((prev) =>
      prev.map((g, i) => (i === index ? { ...g, ...patch } : g)),
    );
  }

  function updateSizeRow(
    groupIndex: number,
    rowKey: string,
    patch: Partial<SizeRowState>,
  ) {
    setColorGroups((prev) =>
      prev.map((g, i) =>
        i === groupIndex
          ? {
              ...g,
              sizes: g.sizes.map((r) =>
                r.key === rowKey ? { ...r, ...patch } : r,
              ),
              sizeNotice: null,
            }
          : g,
      ),
    );
  }

  function removeSizeRow(groupIndex: number, rowKey: string) {
    setColorGroups((prev) =>
      prev.map((g, i) =>
        i === groupIndex
          ? {
              ...g,
              sizes: g.sizes.filter((r) => r.key !== rowKey),
              sizeNotice: null,
            }
          : g,
      ),
    );
  }

  /** Adds the size(s) typed in the "add size" box. Several can be typed at
   * once, separated by a comma (، or ,) or a new line: "S، M، L". */
  function addSizesFromDraft(groupIndex: number) {
    setColorGroups((prev) =>
      prev.map((g, i) => {
        if (i !== groupIndex) return g;

        const names = g.sizeDraft
          .split(/[,،\n]+/)
          .map((n) => n.trim())
          .filter(Boolean);
        if (names.length === 0) return g;

        const taken = new Set(g.sizes.map((r) => sizeKey(r.name)));
        const added: SizeRowState[] = [];
        const skipped: string[] = [];
        for (const n of names) {
          if (n.length > MAX_SIZE_NAME_LENGTH) {
            return {
              ...g,
              sizeNotice: `نام سایز نباید بیشتر از ${MAX_SIZE_NAME_LENGTH} حرف باشد.`,
            };
          }
          const k = sizeKey(n);
          if (taken.has(k)) {
            skipped.push(n);
            continue;
          }
          taken.add(k);
          added.push({
            key: crypto.randomUUID(),
            name: n,
            note: "",
            stock: "0",
          });
        }

        return {
          ...g,
          sizes: [...g.sizes, ...added],
          sizeDraft: added.length > 0 ? "" : g.sizeDraft,
          sizeNotice: skipped.length
            ? `سایز ${skipped.map((n) => `«${n}»`).join("، ")} از قبل برای این رنگ ثبت شده است.`
            : null,
        };
      }),
    );
  }

  /** Copies the size names and notes (not the stock) of another color. */
  function copySizesFrom(targetIndex: number, sourceIndex: number) {
    setColorGroups((prev) => {
      const source = prev[sourceIndex];
      if (!source) return prev;
      return prev.map((g, i) =>
        i === targetIndex
          ? {
              ...g,
              sizes: source.sizes.map((r) => ({
                key: crypto.randomUUID(),
                name: r.name,
                note: r.note,
                stock: "0",
              })),
              sizeNotice: null,
            }
          : g,
      );
    });
  }

  function addColorGroup() {
    setColorGroups((prev) => [...prev, newColorGroup()]);
  }

  function removeColorGroup(index: number) {
    setColorGroups((prev) => prev.filter((_, i) => i !== index));
  }

  /** "Copy the sizes of …" shortcut for a color that has none yet — offers the
   * nearest other color that has some, so the same sizes aren't retyped. */
  function renderCopySizes(index: number) {
    const sourceIndex = colorGroups
      .map((_, i) => i)
      .filter((i) => i !== index && colorGroups[i].sizes.length > 0)
      .sort((a, b) => Math.abs(a - index) - Math.abs(b - index))[0];
    if (sourceIndex === undefined) return null;
    const source = colorGroups[sourceIndex];
    return (
      <button
        type="button"
        onClick={() => copySizesFrom(index, sourceIndex)}
        className="self-start text-xs text-accent-2 transition-colors hover:underline"
      >
        کپی سایزهای «{source.name.trim() || `مدل ${sourceIndex + 1}`}»
      </button>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const colorGroupsInput: ColorGroupInput[] = colorGroups.map((g) => ({
      name: g.name,
      hexValue: g.hexValue,
      images: g.images,
      sizes: g.sizes.map((r) => ({
        name: r.name,
        note: r.note.trim() || null,
        stock: Number(r.stock),
      })),
    }));

    const input: ProductFormInput = {
      name,
      slug,
      categoryId,
      price: Number(price),
      compareAtPrice: compareAtPrice ? Number(compareAtPrice) : null,
      description,
      isPublished,
      isFeatured,
      isNew,
      colorGroups: colorGroupsInput,
    };

    const result = isEdit
      ? await updateProduct(product.id, input)
      : await createProduct(input);
    setLoading(false);

    if ("error" in result) {
      setError(result.error ?? "خطایی رخ داد.");
      return;
    }
    toast.success(isEdit ? "محصول به‌روزرسانی شد" : "محصول ساخته شد");
    router.push("/admin/products");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-5 rounded-lg border border-border p-6 lg:col-span-2">
          <h2 className="text-sm font-medium">اطلاعات پایه</h2>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">نام محصول</Label>
            <Input
              id="name"
              required
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="slug">اسلاگ (برای آدرس صفحه)</Label>
            <Input
              id="slug"
              required
              dir="ltr"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
            />
            <p className="text-xs text-muted-foreground">
              فقط حروف انگلیسی کوچک، عدد و خط‌تیره — مثل{" "}
              <span dir="ltr">pirahan-abi</span>
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category">دسته‌بندی</Label>
            <Select value={categoryId} onValueChange={setCategoryId} required>
              <SelectTrigger id="category" className="w-full" dir="rtl">
                <SelectValue placeholder="دسته‌بندی را انتخاب کنید" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">
                    <span>{c.title}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="price">قیمت (تومان)</Label>
              <Input
                id="price"
                thousandSeparator
                required
                dir="ltr"
                min={0}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="compareAtPrice">
                قیمت قبل از تخفیف (اختیاری)
              </Label>
              <Input
                id="compareAtPrice"
                thousandSeparator
                dir="ltr"
                min={0}
                value={compareAtPrice}
                onChange={(e) => setCompareAtPrice(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="description">توضیحات</Label>
            <textarea
              id="description"
              required
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded-md border border-input bg-background px-3.5 py-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-4 rounded-lg border border-border p-6">
            <h2 className="text-sm font-medium">وضعیت</h2>
            <ToggleRow
              label="منتشرشده"
              description="در فروشگاه نمایش داده شود"
              checked={isPublished}
              onChange={setIsPublished}
            />
            <ToggleRow
              label="محصول ویژه"
              description="در صفحه اصلی نمایش داده شود"
              checked={isFeatured}
              onChange={setIsFeatured}
            />
            <ToggleRow
              label="جدید"
              description="نشان «جدید» روی محصول"
              checked={isNew}
              onChange={setIsNew}
            />
          </div>
        </div>
      </div>

      {/* Color / variant blocks — full width, since each one carries its own
          picker, its own sizes + stock, and image uploader. */}
      <div className="flex flex-col gap-5">
        <div>
          <h2 className="text-sm font-medium">
            مدل‌ها (رنگ، سایز، موجودی و عکس)
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            برای هر رنگی که این محصول در آن موجود است، یک مدل جداگانه اضافه
            کنید. سایزها و موجودی را هم داخل همان رنگ بنویسید — هر رنگ سایزهای
            مخصوص خودش را دارد.
          </p>
        </div>

        {colorGroups.map((group, index) => (
          <div
            key={group.key}
            className="flex flex-col gap-5 rounded-lg border border-border p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">مدل {index + 1}</h3>
              {colorGroups.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeColorGroup(index)}
                  aria-label="حذف این مدل"
                  className="flex items-center gap-1 text-xs text-destructive transition-colors hover:underline"
                >
                  <X className="size-3.5" />
                  حذف مدل
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-[auto_1fr]">
              <div className="flex flex-col items-start gap-2.5">
                <Label>رنگ</Label>
                <HexColorPicker
                  color={group.hexValue}
                  onChange={(hex) => updateGroup(index, { hexValue: hex })}
                />
                <div className="flex items-center gap-2">
                  <span
                    className="size-6 shrink-0 rounded-full border border-border"
                    style={{ backgroundColor: group.hexValue }}
                  />
                  <HexColorInput
                    color={group.hexValue}
                    onChange={(hex) => updateGroup(index, { hexValue: hex })}
                    prefixed
                    dir="ltr"
                    className="h-9 w-28 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`color-name-${index}`}>نام رنگ</Label>
                  <Input
                    id={`color-name-${index}`}
                    required
                    placeholder="مثلاً قرمز، سرمه‌ای، طوسی روشن"
                    value={group.name}
                    onChange={(e) =>
                      updateGroup(index, { name: e.target.value })
                    }
                    className="max-w-xs"
                  />
                </div>

                <div className="flex flex-col gap-2.5">
                  <Label htmlFor={`size-draft-${index}`}>
                    سایز و موجودی این رنگ
                  </Label>

                  {group.sizes.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <div className="hidden grid-cols-[7rem_5rem_1fr_2rem] gap-2 px-0.5 text-xs text-muted-foreground sm:grid">
                        <span>سایز</span>
                        <span>موجودی</span>
                        <span>توضیح / ابعاد (اختیاری)</span>
                        <span />
                      </div>
                      {group.sizes.map((row) => (
                        <div
                          key={row.key}
                          className="grid grid-cols-[1fr_5rem_2rem] items-center gap-2 sm:grid-cols-[7rem_5rem_1fr_2rem]"
                        >
                          <Input
                            aria-label="نام سایز"
                            required
                            maxLength={MAX_SIZE_NAME_LENGTH}
                            value={row.name}
                            onChange={(e) =>
                              updateSizeRow(index, row.key, {
                                name: e.target.value,
                              })
                            }
                            className="h-9 font-nums"
                          />
                          <Input
                            aria-label={`موجودی سایز ${row.name}`}
                            type="number"
                            dir="ltr"
                            min={0}
                            step={1}
                            value={row.stock}
                            onChange={(e) =>
                              updateSizeRow(index, row.key, {
                                stock: e.target.value,
                              })
                            }
                            className="h-9 px-1 text-center appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                          <Input
                            aria-label={`توضیح سایز ${row.name}`}
                            placeholder="توضیح / ابعاد (اختیاری)"
                            maxLength={120}
                            value={row.note}
                            onChange={(e) =>
                              updateSizeRow(index, row.key, {
                                note: e.target.value,
                              })
                            }
                            className="order-last col-span-full h-9 sm:order-none sm:col-span-1"
                          />
                          <button
                            type="button"
                            onClick={() => removeSizeRow(index, row.key)}
                            aria-label={`حذف سایز ${row.name}`}
                            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive"
                          >
                            <X className="size-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <Input
                      id={`size-draft-${index}`}
                      placeholder="نام سایز — مثلاً M یا ۴۲"
                      value={group.sizeDraft}
                      onChange={(e) =>
                        updateGroup(index, {
                          sizeDraft: e.target.value,
                          sizeNotice: null,
                        })
                      }
                      onKeyDown={(e) => {
                        // Enter adds the size instead of submitting the whole form.
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSizesFromDraft(index);
                        }
                      }}
                      className="h-9 max-w-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addSizesFromDraft(index)}
                      disabled={!group.sizeDraft.trim()}
                    >
                      <Plus className="size-3.5" />
                      افزودن سایز
                    </Button>
                  </div>

                  {group.sizeNotice ? (
                    <p className="text-xs text-destructive">
                      {group.sizeNotice}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {group.sizes.length === 0
                        ? "هنوز سایزی برای این رنگ ثبت نشده. "
                        : ""}
                      برای افزودن چند سایز با هم، آن‌ها را با ویرگول جدا کنید:
                      S، M، L
                    </p>
                  )}

                  {group.sizes.length === 0 && renderCopySizes(index)}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label>عکس‌های این رنگ</Label>
                  <MultiImageUploader
                    images={group.images}
                    onChange={(images) => updateGroup(index, { images })}
                    uploadAction={uploadProductImage}
                  />
                </div>
              </div>
            </div>
          </div>
        ))}

        <button
          type="button"
          onClick={addColorGroup}
          className="flex items-center justify-center gap-1.5 self-start rounded-md border border-dashed border-border px-4 py-2.5 text-sm text-foreground transition-colors hover:border-foreground/40 hover:bg-secondary"
        >
          <Plus className="size-4" />
          افزودن مدل
        </button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex gap-3">
        <Button type="submit" size="lg" disabled={loading}>
          {loading
            ? "در حال ذخیره..."
            : isEdit
              ? "ذخیره تغییرات"
              : "ساخت محصول"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => router.back()}
        >
          انصراف
        </Button>
      </div>
    </form>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm">{label}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
