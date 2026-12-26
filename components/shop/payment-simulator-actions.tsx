"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { completeSimulatedPayment } from "@/app/(shop)/checkout/actions";

export function PaymentSimulatorActions({ orderId }: { orderId: string }) {
  const [loading, setLoading] = useState<"success" | "fail" | null>(null);

  async function handle(outcome: "success" | "fail") {
    setLoading(outcome);
    const result = await completeSimulatedPayment(orderId, outcome);
    if ("error" in result) {
      setLoading(null);
      toast.error(result.error);
      return;
    }
    window.location.href = result.redirectUrl;
  }

  return (
    <div className="mt-8 flex flex-col gap-3">
      <Button size="lg" onClick={() => handle("success")} disabled={!!loading}>
        {loading === "success" ? "در حال پردازش..." : "شبیه‌سازی پرداخت موفق"}
      </Button>
      <Button
        size="lg"
        variant="outline"
        onClick={() => handle("fail")}
        disabled={!!loading}
      >
        {loading === "fail" ? "در حال پردازش..." : "شبیه‌سازی پرداخت ناموفق"}
      </Button>
    </div>
  );
}
