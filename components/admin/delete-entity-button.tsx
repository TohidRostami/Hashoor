"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function DeleteEntityButton({
  name,
  confirmText,
  action,
}: {
  name: string;
  confirmText: string;
  action: () => Promise<unknown>;
}) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function handleDelete() {
    if (!confirm(confirmText)) return;
    startTransition(async () => {
      try {
        const result = await action();
        // اکشن‌ها خطای قابل‌نمایش را به‌شکل { error: "..." } برمی‌گردانند
        const error =
          result && typeof result === "object" && "error" in result
            ? (result as { error?: unknown }).error
            : null;
        if (typeof error === "string" && error) {
          toast.error(error, { duration: 9000 });
          return;
        }
        toast.success("حذف شد");
        router.refresh();
      } catch {
        toast.error("حذف انجام نشد. لطفاً دوباره تلاش کنید.");
      }
    });
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleDelete}
      disabled={isPending}
      aria-label={`حذف ${name}`}
      className="text-muted-foreground hover:text-destructive"
    >
      <Trash2 className="size-4" />
    </Button>
  );
}
