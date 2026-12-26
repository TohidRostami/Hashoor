"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateOrderStatus } from "@/app/admin/orders/actions";
import { ORDER_STATUS_LABELS } from "@/lib/order-status";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

const STATUSES = Object.keys(ORDER_STATUS_LABELS);

export function OrderStatusSelect({
  orderId,
  currentStatus,
}: {
  orderId: string;
  currentStatus: string;
}) {
  const [status, setStatus] = useState(currentStatus);
  const [isPending, startTransition] = useTransition();

  function handleChange(newStatus: string) {
    const previous = status;
    setStatus(newStatus);
    startTransition(async () => {
      const result = await updateOrderStatus(orderId, newStatus);
      if (result && "error" in result) {
        toast.error(result.error);
        setStatus(previous);
        return;
      }
      toast.success("وضعیت سفارش به‌روزرسانی شد");
    });
  }

  return (
    <Select value={status} onValueChange={handleChange} disabled={isPending} dir="rtl">
      <SelectTrigger
        size="sm"
        className="w-44 text-nowrap"
        aria-label="وضعیت سفارش"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUSES.map((s) => (
          <SelectItem key={s} value={s}>
            {ORDER_STATUS_LABELS[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
