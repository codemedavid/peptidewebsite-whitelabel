import "server-only";

// Live count of raffle entries already used, for the slot cap (totalSlots).
// Read at placement (orders.ts stampRaffle) and for the shopper's "N slots
// left" (actions/raffle.ts). Never cached: a cached count would oversell.

import { Prisma } from "@prisma/client";

import { withTenant } from "@/lib/db/tenant-client";
import { ACTIVE_ORDERS_WHERE } from "@/lib/orders/trash";
import { raffleEntriesTaken } from "./raffle-draw";

const MAX_ROWS = 20_000;

export async function countRaffleEntriesTaken(tenantId: string, raffleId: string): Promise<number> {
  if (!raffleId) return 0;
  const rows = await withTenant(tenantId, (db) =>
    db.storefrontOrder.findMany({
      where: { ...ACTIVE_ORDERS_WHERE, raffle: { not: Prisma.AnyNull } },
      select: { status: true, raffle: true },
      take: MAX_ROWS,
    }),
  );
  return raffleEntriesTaken(rows, raffleId);
}
