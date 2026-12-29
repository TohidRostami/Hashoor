import { prisma } from "@/lib/db";
import {
  DEFAULT_SHIPPING_METHODS,
  type ShippingMethodOption,
} from "@/lib/shipping-methods";

/** A carrier as the admin sees it, inactive ones included. */
export type AdminShippingMethod = ShippingMethodOption & {
  isActive: boolean;
};

const ORDER = [{ sortOrder: "asc" }, { createdAt: "asc" }] as const;

/** Written into the table the first time it is read empty — a new shop starts with these two. */
async function seedDefaults(): Promise<void> {
  for (const [i, m] of DEFAULT_SHIPPING_METHODS.entries()) {
    try {
      await prisma.shippingMethod.create({
        data: { title: m.title, description: m.description, sortOrder: i },
      });
    } catch (e) {
      // Two requests seeding at once: the unique title makes the second one a no-op.
      // By `code`, not `instanceof` — a bundler can load the Prisma runtime twice.
      const duplicate =
        typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";
      if (!duplicate) throw e;
    }
  }
}

/**
 * Used when the table can't be read at all — in practice, a deploy that
 * forgot `npm run db:apply`. Checkout keeps working with the two original
 * carriers instead of failing, and the log says why.
 */
function fallbackOptions(reason: unknown): ShippingMethodOption[] {
  console.error(
    "[shipping] couldn't read the shipping_method table — run `npm run db:apply`. Using the default carriers meanwhile:",
    reason instanceof Error ? reason.message : reason,
  );
  return DEFAULT_SHIPPING_METHODS.map((m) => ({
    id: `default:${m.title}`,
    title: m.title,
    description: m.description,
  }));
}

/** The carriers a customer can pick right now, in the admin's order. */
export async function listActiveShippingMethods(): Promise<
  ShippingMethodOption[]
> {
  try {
    const find = () =>
      prisma.shippingMethod.findMany({
        where: { isActive: true },
        orderBy: [...ORDER],
        select: { id: true, title: true, description: true },
      });
    let rows = await find();
    if (rows.length === 0 && (await prisma.shippingMethod.count()) === 0) {
      await seedDefaults();
      rows = await find();
    }
    return rows;
  } catch (e) {
    return fallbackOptions(e);
  }
}

/** One carrier the customer may choose now, or null if it was removed / switched off since the page loaded. */
export async function findActiveShippingMethod(
  id: string,
): Promise<ShippingMethodOption | null> {
  const methods = await listActiveShippingMethods();
  return methods.find((m) => m.id === id) ?? null;
}

/** For the settings page: every carrier, plus whether the table could be read. */
export async function listShippingMethodsForAdmin(): Promise<{
  methods: AdminShippingMethod[];
  tableMissing: boolean;
}> {
  try {
    const find = () =>
      prisma.shippingMethod.findMany({
        orderBy: [...ORDER],
        select: {
          id: true,
          title: true,
          description: true,
          isActive: true,
        },
      });
    let methods = await find();
    if (methods.length === 0) {
      await seedDefaults();
      methods = await find();
    }
    return { methods, tableMissing: false };
  } catch (e) {
    console.error(
      "[shipping] settings page couldn't read shipping_method — run `npm run db:apply`:",
      e instanceof Error ? e.message : e,
    );
    return { methods: [], tableMissing: true };
  }
}
