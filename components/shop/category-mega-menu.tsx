"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ChevronDown, Shirt } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { ProductPlaceholder } from "@/components/shared/product-placeholder";
import type { GarmentVariant } from "@/components/shared/garment-glyph";
import type { CategoryDTO } from "@/lib/types";
import { cn } from "@/lib/utils";

// slugهایی که برای‌شان طرح placeholder آماده داریم؛ بقیه آیکن ساده می‌گیرند.
const GARMENT_VARIANTS = new Set<string>([
  "shirts",
  "tshirts",
  "pants",
  "outerwear",
  "shoes",
  "accessories",
]);

// تأخیر کوتاه قبل از بسته شدن با هاور، تا حرکت ماوس از دکمه به پنل منو را نبُرد.
const CLOSE_DELAY_MS = 150;

/**
 * منوی بازشونده‌ی «دسته‌بندی محصولات» برای دسکتاپ.
 *
 * - با هاور (فقط ماوس) باز می‌شود و با خروج ماوس بسته می‌شود.
 * - کلیک روی دکمه، منو را «ثابت» می‌کند (برای تاچ و کیبورد هم همین مسیر کار
 *   می‌کند)؛ ثابت‌شده با کلیک بیرون، Esc، یا انتخاب یک دسته بسته می‌شود.
 */
export function CategoryMegaMenu({
  label,
  categories,
}: {
  label: string;
  categories: CategoryDTO[];
}) {
  const [open, setOpen] = useState(false);
  const pinnedRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const reduceMotion = useReducedMotion();

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearCloseTimer();
    pinnedRef.current = false;
    setOpen(false);
  }, [clearCloseTimer]);

  // پاک‌سازی تایمر هنگام unmount
  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  // کلیک/تاچ بیرون از منو
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, close]);

  if (categories.length === 0) {
    return (
      <Link
        href="/products"
        className="text-sm text-foreground/80 transition-colors hover:text-foreground"
      >
        {label}
      </Link>
    );
  }

  const manyCategories = categories.length > 6;

  return (
    <div
      ref={rootRef}
      className="flex h-16 items-center"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        clearCloseTimer();
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse" || pinnedRef.current) return;
        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
          // اگر در فاصله‌ی تأخیر منو «ثابت» شد، نباید بسته شود
          if (!pinnedRef.current) setOpen(false);
        }, CLOSE_DELAY_MS);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          close();
          buttonRef.current?.focus();
        }
      }}
      onBlur={(e) => {
        // فوکوس به المانی بیرون از منو رفت (مثلاً با Tab)
        const next = e.relatedTarget as Node | null;
        if (next && !e.currentTarget.contains(next)) close();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          clearCloseTimer();
          if (!open) {
            pinnedRef.current = true;
            setOpen(true);
          } else if (pinnedRef.current) {
            close();
          } else {
            // با هاور باز شده بود؛ کلیک یعنی «باز بماند»
            pinnedRef.current = true;
          }
        }}
        className={cn(
          "flex items-center gap-1 text-sm transition-colors hover:text-foreground",
          open ? "text-foreground" : "text-foreground/80",
        )}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
      >
        {label}
        <ChevronDown
          className={cn(
            "size-3.5 transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={panelId}
            initial={{ opacity: 0, y: reduceMotion ? 0 : -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduceMotion ? 0 : -6 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            // نسبت به هدر (sticky) جای‌گذاری می‌شود و زیر آن وسط‌چین است.
            className="pointer-events-none absolute inset-x-0 top-full z-50 flex justify-center px-4"
          >
            {/* pt-2: فاصله‌ی بصری بین هدر و کارت، ولی هنوز بخشی از ناحیه‌ی هاور */}
            <div
              className={cn(
                "pointer-events-auto w-full pt-2",
                manyCategories ? "max-w-4xl" : "max-w-2xl",
              )}
            >
              <ul
                className={cn(
                  "grid gap-1 rounded-2xl border border-border bg-popover p-3 shadow-xl",
                  manyCategories ? "grid-cols-3" : "grid-cols-2",
                )}
              >
                {categories.map((cat) => (
                  <li key={cat.id}>
                    <Link
                      href={`/products/category/${cat.slug}`}
                      onClick={close}
                      className="group flex items-start gap-3 rounded-xl p-3 transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span className="relative size-14 shrink-0 overflow-hidden rounded-full border border-border bg-secondary">
                        {cat.image ? (
                          <Image
                            src={cat.image}
                            alt=""
                            fill
                            sizes="56px"
                            className="object-cover transition-transform duration-300 group-hover:scale-110"
                          />
                        ) : GARMENT_VARIANTS.has(cat.slug) ? (
                          <ProductPlaceholder
                            variant={cat.slug as GarmentVariant}
                            className="h-full w-full"
                          />
                        ) : (
                          <Shirt
                            className="absolute inset-0 m-auto size-6 text-muted-foreground"
                            strokeWidth={1.4}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <span className="min-w-0 pt-0.5">
                        <span className="block text-sm font-medium text-foreground">
                          {cat.title}
                        </span>
                        {cat.description && (
                          <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-muted-foreground">
                            {cat.description}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
