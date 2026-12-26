import { after } from "next/server";

import { prisma } from "@/lib/db";
import { formatPrice, toPersianDigits } from "@/lib/format";
import { toIranMobileE164 } from "@/lib/security/phone";
import {
  markOrderPaid as markPaid,
  type MarkPaidResult,
} from "@/lib/orders/lifecycle";
import { sendTemplateSms } from "@/lib/sms";

/**
 * SMS after a successful online purchase: one to the customer, one to each
 * admin phone. The TEXT of both messages lives in templates you write and
 * get approved in the sms.ir panel; this code only fills in the variables.
 *
 * Environment (all optional — a message is simply skipped if its template
 * id is missing):
 *
 *   SMSIR_ORDER_CUSTOMER_TEMPLATE_ID   template sent to the buyer
 *   SMSIR_ORDER_CUSTOMER_PARAMS        variables that template uses  (default: NAME,ORDERNUMBER,TOTAL)
 *   SMSIR_ORDER_ADMIN_TEMPLATE_ID      template sent to the admin(s)
 *   SMSIR_ORDER_ADMIN_PARAMS           variables that template uses  (default: FULLNAME,PHONE,ORDERNUMBER,TOTAL)
 *   SMSIR_ADMIN_PHONES                 admin mobile numbers, comma-separated
 *
 * Available variables (write them in the template as #NAME#, #TOTAL#, …):
 *   NAME         buyer's first name         FULLNAME     buyer's full name
 *   ORDERNUMBER  e.g. HSH-20261104-1234     TOTAL        amount in toman, e.g. ۱,۲۵۰,۰۰۰
 *   ITEMS        number of items            PHONE        buyer's mobile (admin use)
 *
 * sms.ir matches variables by NAME, case-sensitively. If your template
 * writes a variable differently, map it:  NAME=Name,ORDERNUMBER=OrderNo
 */

export const CUSTOMER_KEYS = [
  "NAME",
  "FULLNAME",
  "ORDERNUMBER",
  "TOTAL",
  "ITEMS",
] as const;
export const ADMIN_KEYS = [...CUSTOMER_KEYS, "PHONE"] as const;
type ParamKey = (typeof ADMIN_KEYS)[number];

const DEFAULT_CUSTOMER_PARAMS = "NAME,ORDERNUMBER,TOTAL";
const DEFAULT_ADMIN_PARAMS = "FULLNAME,PHONE,ORDERNUMBER,TOTAL";

/** Kept short on purpose: SMS template variables are length-limited by the provider. */
const MAX_VALUE_LENGTH = 25;

export type ParamSpec = { key: ParamKey; name: string };
export type TemplateConfig = { templateId: number; params: ParamSpec[] };
export type OrderSmsConfig = {
  customer: TemplateConfig | null;
  admin: TemplateConfig | null;
  adminPhones: string[];
};

export type OrderForSms = {
  orderNumber: string;
  total: number;
  user: { name: string; phoneNumber: string | null } | null;
  items: { quantity: number }[];
};

export type SmsJob = {
  kind: "customer" | "admin";
  to: string;
  templateId: number;
  parameters: { name: string; value: string }[];
};

export type SendFn = (
  phone: string,
  templateId: number,
  parameters: { name: string; value: string }[],
) => Promise<{ success: boolean }>;

// ── configuration ─────────────────────────────────────────────────────────

/** "NAME,ORDERNUMBER=OrderNo" → [{key:"NAME",name:"NAME"},{key:"ORDERNUMBER",name:"OrderNo"}] */
export function parseParams(
  raw: string | undefined,
  fallback: string,
  allowed: readonly string[],
): ParamSpec[] {
  const source = raw && raw.trim() ? raw : fallback;
  const specs: ParamSpec[] = [];
  for (const part of source.split(",")) {
    const [rawKey, rawName] = part.split("=").map((s) => s.trim());
    const key = (rawKey ?? "").toUpperCase();
    if (!key) continue;
    if (!allowed.includes(key)) {
      console.warn(
        `[order-sms] unknown variable "${rawKey}" ignored (allowed: ${allowed.join(", ")})`,
      );
      continue;
    }
    specs.push({ key: key as ParamKey, name: rawName || key });
  }
  return specs;
}

function templateConfig(
  idRaw: string | undefined,
  paramsRaw: string | undefined,
  fallbackParams: string,
  allowed: readonly string[],
): TemplateConfig | null {
  const templateId = Number(idRaw);
  if (!idRaw || !Number.isInteger(templateId) || templateId <= 0) return null;
  return {
    templateId,
    params: parseParams(paramsRaw, fallbackParams, allowed),
  };
}

export function readOrderSmsConfig(
  env: Record<string, string | undefined> = process.env,
): OrderSmsConfig {
  const adminPhones: string[] = [];
  for (const raw of (env.SMSIR_ADMIN_PHONES ?? "").split(",")) {
    if (!raw.trim()) continue;
    const phone = toIranMobileE164(raw.trim());
    if (!phone) {
      console.warn(
        `[order-sms] invalid number in SMSIR_ADMIN_PHONES ignored: "${raw.trim()}"`,
      );
      continue;
    }
    if (!adminPhones.includes(phone)) adminPhones.push(phone);
  }
  return {
    customer: templateConfig(
      env.SMSIR_ORDER_CUSTOMER_TEMPLATE_ID,
      env.SMSIR_ORDER_CUSTOMER_PARAMS,
      DEFAULT_CUSTOMER_PARAMS,
      CUSTOMER_KEYS,
    ),
    admin: templateConfig(
      env.SMSIR_ORDER_ADMIN_TEMPLATE_ID,
      env.SMSIR_ORDER_ADMIN_PARAMS,
      DEFAULT_ADMIN_PARAMS,
      ADMIN_KEYS,
    ),
    adminPhones,
  };
}

// ── message building (pure) ───────────────────────────────────────────────

/**
 * Removes invisible/bidi-control characters and control codes, collapses
 * whitespace and cuts to the provider-safe length. The Persian half-space
 * (ZWNJ, U+200C) is deliberately kept — it is part of real names.
 */
export function cleanValue(value: string): string {
  const s = value
    .replace(/[\u200b\u200d\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...s].slice(0, MAX_VALUE_LENGTH).join("");
}

const looksLikePhone = (name: string) => /^[+\d\s()-]*$/.test(name);

function variables(order: OrderForSms): Record<ParamKey, string> {
  const name = (order.user?.name ?? "").trim();
  const named = name && !looksLikePhone(name);
  const phone = order.user?.phoneNumber ?? "";
  return {
    NAME: named ? name.split(/\s+/)[0] : "مشتری گرامی",
    FULLNAME: named ? name : "بدون‌نام",
    ORDERNUMBER: order.orderNumber,
    TOTAL: formatPrice(order.total),
    ITEMS: toPersianDigits(order.items.reduce((sum, i) => sum + i.quantity, 0)),
    PHONE: phone.startsWith("+98") ? `0${phone.slice(3)}` : phone,
  };
}

export function buildOrderSmsJobs(
  order: OrderForSms,
  cfg: OrderSmsConfig,
): SmsJob[] {
  const vars = variables(order);
  const fill = (specs: ParamSpec[]) =>
    specs.map((p) => ({ name: p.name, value: cleanValue(vars[p.key]) }));
  const jobs: SmsJob[] = [];

  // Only the buyer's VERIFIED account number is ever used. The phone typed
  // into the delivery address is unverified input — texting it would let
  // anyone send SMS to arbitrary numbers by placing an order.
  const buyer = order.user?.phoneNumber
    ? toIranMobileE164(order.user.phoneNumber)
    : null;
  if (cfg.customer && buyer) {
    jobs.push({
      kind: "customer",
      to: buyer,
      templateId: cfg.customer.templateId,
      parameters: fill(cfg.customer.params),
    });
  }
  if (cfg.admin) {
    for (const to of cfg.adminPhones) {
      jobs.push({
        kind: "admin",
        to,
        templateId: cfg.admin.templateId,
        parameters: fill(cfg.admin.params),
      });
    }
  }
  return jobs;
}

const mask = (phone: string) =>
  phone.length > 8 ? `${phone.slice(0, 6)}***${phone.slice(-3)}` : "***";

/** Sends every job independently — one failing never blocks the others. */
export async function sendOrderPaidSms(
  order: OrderForSms,
  cfg: OrderSmsConfig,
  send: SendFn = sendTemplateSms,
): Promise<{ sent: number; failed: number }> {
  const jobs = buildOrderSmsJobs(order, cfg);
  const results = await Promise.allSettled(
    jobs.map((j) => send(j.to, j.templateId, j.parameters)),
  );
  let sent = 0;
  let failed = 0;
  results.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value.success) {
      sent++;
    } else {
      failed++;
      console.error(
        `[order-sms] ${jobs[i].kind} SMS to ${mask(jobs[i].to)} (order ${order.orderNumber}) was not sent`,
      );
    }
  });
  return { sent, failed };
}

// ── the one place an online order becomes "paid" ──────────────────────────

/**
 * Confirms a verified payment: PENDING_PAYMENT → PAID, uses up the customer's
 * discount code, and sends the notifications.
 *
 * The status change itself lives in lib/orders/lifecycle.ts (a single
 * conditional UPDATE, so exactly ONE caller ever wins it): refreshing the
 * result page, double-clicking, or a gateway retrying its callback can never
 * send the SMS twice or use a discount twice. Only the call that actually
 * moved the order ("paid") sends the SMS; repeats come back "already-paid".
 *
 * Both the simulator and the real gateway callback must go through here —
 * never update an order's status to PAID anywhere else.
 */
export async function markOrderPaid(
  orderId: string,
  paymentRefId: string,
): Promise<MarkPaidResult> {
  const result = await markPaid(orderId, paymentRefId);
  if (result !== "paid") return result;

  runInBackground(async () => {
    const order = (await prisma.order.findUnique({
      where: { id: orderId },
      include: { user: true, items: true },
    })) as unknown as OrderForSms | null;
    if (order) await sendOrderPaidSms(order, readOrderSmsConfig());
  });
  return result;
}

/** After the response when running inside a request; plain fire-and-forget otherwise. A notification failure must never break checkout. */
function runInBackground(task: () => Promise<void>): void {
  const safe = () =>
    task().catch((err) =>
      console.error(
        "[order-sms] notification failed:",
        err instanceof Error ? err.message : err,
      ),
    );
  try {
    after(safe);
  } catch {
    void safe();
  }
}
