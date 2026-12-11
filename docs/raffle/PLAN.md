# Raffle promo — build plan (decided 2026-12-11)

Owner decisions: 1 ticket per every ₱X of product spend; tickets count when the
order is CONFIRMED (cancelled = gone); admin Draw button + entry list/CSV;
website + PepWorld app in release 1. First tenant: vrjonina.

## Done
- [x] Pure core `src/lib/storefront/raffle.ts` (config normalize, phase, earned
      tickets, progress/nudge copy, slot lines, order stamp).
- [x] Pure draw `src/lib/storefront/raffle-draw.ts` (numbered entries, weighted
      pickWinner, draw history, CSV).
- [x] `npm run test:raffle` (25 green).
- [x] Step 1 flag + brand projection (FEATURES.STORE_RAFFLE, brand.raffleEntitled/raffle, visibility "raffle").
- [x] Step 2 schema `raffle Json?` (prisma generate done; LIVE DB NOT altered yet), Order.raffle, OrderItem.raffleSlot, db-mapping, stockItems skips slots.
- [x] Step 3 server: orders.ts splitRaffleLines → validateSlotOnlyOrder / stampRaffle (end of validateLiveOrder, before QR PH fee). Still TODO: admin order-edit preserve slot lines; GB report readers skip raffleSlot.

- [x] Step 4 admin: src/actions/raffle.ts (get/save/draw/export/my tickets), AdminRaffle.tsx + RaffleSettingsCard.tsx + raffle-admin.css, view "raffle" in AdminPage/admin-nav/staff-permissions/visibility. tsc clean.

- [x] Step 5 storefront (web): store.tsx raffleSlots/setRaffleSlots (cleared by clearCart);
      CartCheckout: raffle vars after `lines`, slotOnly skips shipping/address/admin fee/rules,
      slotsTotal in total + QR PH base, slot line appended to items, "Raffle slots × N" total row,
      RaffleCartPanel (nudge/progress/stepper); RafflePrizeBubble + sheet mounted in
      StorefrontApp; raffle.css. tsc clean; raffle/referrals/mega-sale/made-to-order/
      variant-inventory/checkout-buttons tests green.
      Known gaps: admin order edit keeps slot lines (by index) but changing slot qty doesn't
      re-stamp tickets; order-confirmed/track pages don't show tickets yet.

- [x] Step 6 server half: shop-flow itemsFor(raffleSlots) + slots-only (no courier/address),
      ShopCatalog.raffle, ShopRaffle type, ShopQuote.raffle, OrderQuote.raffle, request raffleSlots.
      App UI delegated to a subagent (mobile/src only).
- [x] Order-confirmed page shows the order's raffle entries.

## ROLLOUT ORDER (critical)
Prisma reads every column on un-selected queries, so deploying before the live
DB has StorefrontOrder.raffle breaks ALL order reads ("column does not exist").
1. ALTER TABLE "StorefrontOrder" ADD COLUMN "raffle" JSONB; (additive) then re-run
   prisma/lockdown-public-api.sql. 2. Register Feature storefront.raffle
   (db:sync-features or setTenantFeatureAction self-heal) and grant vrjonina.
3. Deploy. 4. Owner configures the raffle in store admin → Raffle. 5. App build 1.0.8.

## Remaining (steps 1-5 above are DONE; continue at 6)
1. Feature flag `storefront.raffle` (operator grant, default OFF; register like
   storefront.referrals) + Brand projection (`brand.raffle`, stripped when not
   entitled) in storefront-brand.ts / page.tsx.
2. Schema: `StorefrontOrder.raffle Json?` (additive; live DB by hand like
   referrals: migrate-diff SQL + prisma/lockdown-public-api.sql). Order type
   `raffle?: OrderRaffle`; OrderItem `raffleSlot?: true`; dbOrderToStorefront +
   orderToDbCreate carry both.
3. orders.ts validateLiveOrder: split slot lines off BEFORE repriceOrderItems
   (splitRaffleLines); slot-only order skips product validators + shipping
   (fee 0, courier ""); after stampDiscount and BEFORE stampPaymentFee append
   the server-built `raffleSlotLine` (config price) when slotsAllowed + live;
   stamp `p.raffle = { raffleId, title, earned: ticketsEarned(product subtotal),
   bought }` when live. Same in the demo path + quote action. Stock/GB/report
   readers must skip `raffleSlot` lines (no productId; check name-fallback
   matchers). Admin order edit must preserve slot lines.
4. Admin: Promo → "Raffle" panel (config editor + prizes w/ ImageKit upload,
   permit no., slot sales off/with_order/standalone) via patchBrandingConfig;
   Entries tab (buildRaffleEntries over orders with raffle != null), CSV
   export, Draw button (crypto.randomInt, saved to branding.config.raffleDraws,
   row-locked write), staff module permission.
5. Storefront: checkout nudge + "Buy another slot" stepper (CartCheckout),
   slot-only checkout (skip address/shipping step), Shopee-style round prize
   bubble (fixed corner, prize image + "Chance to win HIFU", dismissible per
   session) → raffle sheet (prizes, end date, mechanics, permit, "Buy a slot",
   my entries if signed in). Order confirmation + track page show tickets.
6. App (PepWorld): shop catalog carries raffle; bubble + sheet; cart nudge +
   slot stepper; quote/placement echo slots (gate on a new request flag so old
   builds aren't charged for slots they can't show). Version bump 1.0.8.
7. Rollout: grant vrjonina, configure raffle (now → 2027-02-01), deploy.
