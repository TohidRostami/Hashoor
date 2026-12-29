"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { DeleteEntityButton } from "@/components/admin/delete-entity-button";
import type { AdminShippingMethod } from "@/lib/queries/shipping-methods";
import {
  createShippingMethod,
  deleteShippingMethod,
  moveShippingMethod,
  updateShippingMethod,
  type ShippingMethodInput,
} from "@/app/admin/settings/shipping-actions";

/**
 * Add, edit, reorder, switch off and delete the carriers customers choose
 * from at checkout. Each change is saved on its own (it does not wait for
 * the settings form's save button).
 */
export function ShippingMethodsManager({
  methods,
  tableMissing,
}: {
  methods: AdminShippingMethod[];
  tableMissing: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // null: nothing open · "new": the add form · an id: that row is being edited
  const [editing, setEditing] = useState<string | "new" | null>(null);

  function run(
    task: () => Promise<{ success: true } | { error: string }>,
    done?: string,
  ) {
    startTransition(async () => {
      try {
        const result = await task();
        if ("error" in result) {
          toast.error(result.error, { duration: 8000 });
          return;
        }
        if (done) toast.success(done);
        setEditing(null);
        router.refresh();
      } catch {
        toast.error("انجام نشد. لطفاً دوباره تلاش کنید.");
      }
    });
  }

  return (
    <section
      aria-labelledby="shipping-methods-title"
      className="flex max-w-xl flex-col gap-4 rounded-lg border border-border p-6"
    >
      <div>
        <h2 id="shipping-methods-title" className="text-sm font-medium">
          روش‌های ارسال
        </h2>
        <p className="mt-1 text-xs leading-6 text-muted-foreground">
          مشتری هنگام ثبت سفارش یکی از این روش‌ها را انتخاب می‌کند. همه‌ی
          روش‌ها پس‌کرایه‌اند (هزینه‌ی ارسال هنگام تحویل به حمل‌کننده پرداخت
          می‌شود). روش غیرفعال به مشتری نشان داده نمی‌شود. تغییر نام یا حذف یک
          روش، سفارش‌های قبلی را عوض نمی‌کند.
        </p>
      </div>

      {tableMissing && (
        <p
          role="alert"
          className="rounded-md bg-secondary p-3 text-xs leading-6 text-destructive"
        >
          جدول روش‌های ارسال هنوز در دیتابیس ساخته نشده است. روی سرور دستور{" "}
          <code dir="ltr">npm run db:apply</code> را اجرا کنید و صفحه را تازه
          کنید. تا آن موقع، فروشگاه با دو روش پیش‌فرض (پست و تیپاکس) کار
          می‌کند.
        </p>
      )}

      <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
        {methods.map((m, i) =>
          editing === m.id ? (
            <li key={m.id} className="p-4">
              <MethodForm
                initial={m}
                submitLabel="ذخیره"
                pending={pending}
                onCancel={() => setEditing(null)}
                onSubmit={(input) =>
                  run(() => updateShippingMethod(m.id, input), "ذخیره شد")
                }
              />
            </li>
          ) : (
            <li
              key={m.id}
              className="flex flex-wrap items-center gap-3 p-4 sm:flex-nowrap"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span
                  className={`text-sm font-medium ${m.isActive ? "" : "text-muted-foreground line-through"}`}
                >
                  {m.title}
                </span>
                {m.description && (
                  <span className="text-xs text-muted-foreground">
                    {m.description}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1">
                <Switch
                  checked={m.isActive}
                  disabled={pending}
                  aria-label={`فعال بودن ${m.title}`}
                  onCheckedChange={(checked) =>
                    run(
                      () =>
                        updateShippingMethod(m.id, {
                          title: m.title,
                          description: m.description ?? "",
                          isActive: checked,
                        }),
                      checked ? "فعال شد" : "غیرفعال شد",
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending || i === 0}
                  aria-label={`بردن ${m.title} به بالا`}
                  onClick={() => run(() => moveShippingMethod(m.id, "up"))}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending || i === methods.length - 1}
                  aria-label={`بردن ${m.title} به پایین`}
                  onClick={() => run(() => moveShippingMethod(m.id, "down"))}
                >
                  <ArrowDown className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  aria-label={`ویرایش ${m.title}`}
                  onClick={() => setEditing(m.id)}
                >
                  <Pencil className="size-4" />
                </Button>
                <DeleteEntityButton
                  name={m.title}
                  confirmText={`روش ارسال «${m.title}» حذف شود؟ سفارش‌های قبلی تغییری نمی‌کنند.`}
                  action={() => deleteShippingMethod(m.id)}
                />
              </div>
            </li>
          ),
        )}
        {methods.length === 0 && !tableMissing && (
          <li className="p-4 text-sm text-muted-foreground">
            هنوز روش ارسالی تعریف نشده است.
          </li>
        )}
      </ul>

      {editing === "new" ? (
        <div className="rounded-md border border-border p-4">
          <MethodForm
            initial={{ title: "", description: "", isActive: true }}
            submitLabel="افزودن"
            pending={pending}
            onCancel={() => setEditing(null)}
            onSubmit={(input) =>
              run(() => createShippingMethod(input), "روش ارسال اضافه شد")
            }
          />
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={tableMissing || pending}
          onClick={() => setEditing("new")}
        >
          <Plus className="size-4" />
          افزودن روش ارسال
        </Button>
      )}
    </section>
  );
}

function MethodForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial: { title: string; description: string | null; isActive: boolean };
  submitLabel: string;
  pending: boolean;
  onSubmit: (input: ShippingMethodInput) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description ?? "");

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onSubmit({ title, description, isActive: initial.isActive });
  }

  // A nested <form> inside the settings <form> would be invalid HTML; this
  // component is rendered outside it, and the id keeps labels unique per row.
  const key = initial.title || "new";
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`ship-title-${key}`}>نام روش ارسال</Label>
        <Input
          id={`ship-title-${key}`}
          value={title}
          maxLength={40}
          required
          placeholder="مثلاً پست پیشتاز"
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`ship-desc-${key}`}>توضیح (اختیاری)</Label>
        <Input
          id={`ship-desc-${key}`}
          value={description}
          maxLength={120}
          placeholder="مثلاً ارسال با شرکت ملی پست"
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "در حال ذخیره..." : submitLabel}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          انصراف
        </Button>
      </div>
    </form>
  );
}
