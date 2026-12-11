import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GroupBuyJoinState, PlaceShopOrderRequest, ShopCatalog, ShopOrdersResponse, ShopQuoteRequest, ShopRaffle } from "@shop-contract";
import * as WebBrowser from "expo-web-browser";
import type { UploadFile } from "@/api/client";
import { shopApi, shopKeys, type GroupBuyJoinStepResult } from "./api";
import { useNow } from "@/features/community/hooks/useMotion";
import { reconcileCart, type CartRow } from "./lib/cart";
import { clampSlots, isRaffleLive, slotsAllowed } from "./lib/raffle";
import { useShop } from "./ShopProvider";

const CATALOG_STALE_MS = 60_000;
const QUOTE_DEBOUNCE_MS = 450;
/** The raffle window is re-checked on this clock (it ships a window, not a "live" flag). */
const RAFFLE_TICK_MS = 60_000;

/** The shop's catalog for whoever is shopping (guest → ?store=, customer → session). */
export function useCatalog() {
  const { scope, who, mode } = useShop();
  return useQuery({
    queryKey: shopKeys.catalog(scope),
    queryFn: () => shopApi.catalog(who),
    enabled: mode !== "off",
    staleTime: CATALOG_STALE_MS,
  });
}

/**
 * The cart matched to the catalog. Lines over the stock left are shown (and
 * sent) clamped, with a note; the saved cart keeps what the shopper chose, so
 * a restock doesn't silently lose their quantity.
 */
export function useCartRows(catalog: ShopCatalog | undefined): CartRow[] {
  const { lines } = useShop();
  return useMemo(() => (catalog ? reconcileCart(lines, catalog).rows : []), [catalog, lines]);
}

/** The catalog's raffle while the phone's clock says it is live, else null. */
export function useLiveRaffle(raffle: ShopRaffle | null | undefined): ShopRaffle | null {
  const now = useNow(RAFFLE_TICK_MS);
  return raffle && isRaffleLive(raffle, now) ? raffle : null;
}

/**
 * The raffle slots this cart sends with its quote and order: the saved count,
 * but 0 unless the raffle is live and this cart may buy slots (so an ended
 * raffle never leaves a cart stuck on the server's refusal).
 */
export function useCartSlots(raffle: ShopRaffle | null, hasProducts: boolean): number {
  const { raffleSlots } = useShop();
  // `raffle` is already live-filtered (useLiveRaffle).
  return raffle && slotsAllowed(raffle, hasProducts) ? clampSlots(raffleSlots) : 0;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * The server's live quote for a request (debounced while the shopper taps a
 * stepper). Keeps showing the last good quote while the next one loads;
 * `isStale` says the numbers on screen are for an older request.
 */
export function useQuote(body: ShopQuoteRequest | null) {
  const { scope, who, mode } = useShop();
  const key = body ? JSON.stringify(body) : "";
  const debouncedKey = useDebounced(key, QUOTE_DEBOUNCE_MS);
  const request = useMemo(() => (debouncedKey ? (JSON.parse(debouncedKey) as ShopQuoteRequest) : null), [debouncedKey]);
  const q = useQuery({
    queryKey: shopKeys.quote(scope, request ?? { lines: [] }),
    queryFn: () => shopApi.quote(who, request as ShopQuoteRequest),
    // A raffle-slots-only cart has no lines but still needs the server's price.
    enabled: mode !== "off" && !!request && (request.lines.length > 0 || (request.raffleSlots ?? 0) > 0),
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 60_000,
  });
  const isStale = key !== debouncedKey || q.isFetching || q.isPlaceholderData;
  return { ...q, isStale };
}

export function useMyOrders() {
  const { scope, mode } = useShop();
  return useQuery({
    queryKey: shopKeys.myOrders(scope),
    queryFn: shopApi.myOrders,
    enabled: mode === "customer",
  });
}

export function usePlaceOrder() {
  const { scope } = useShop();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PlaceShopOrderRequest) => shopApi.placeOrder(body),
    onSuccess: ({ order }) => {
      // Show it in My orders straight away (the refetch confirms it).
      qc.setQueryData<ShopOrdersResponse>(shopKeys.myOrders(scope), (prev) => ({
        orders: [order, ...(prev?.orders ?? []).filter((o) => o.orderNumber !== order.orderNumber)],
        rounds: prev?.rounds ?? [],
      }));
      void qc.invalidateQueries({ queryKey: shopKeys.myOrders(scope) });
      // Stock just moved.
      void qc.invalidateQueries({ queryKey: shopKeys.catalog(scope) });
    },
  });
}

export function useUploadProof() {
  return useMutation({
    mutationFn: ({ file, signal }: { file: UploadFile; signal?: AbortSignal }) => shopApi.uploadProof(file, signal),
  });
}

// ── Paid Access group-buy join (src/modules/paid-access) ───────────────────────────────

/** The shopper's way into a gated round. Signed-in customers only. */
export function useGroupBuyJoin(roundId: string | null) {
  const { scope, mode } = useShop();
  return useQuery({
    queryKey: shopKeys.groupBuyJoin(scope, roundId ?? ""),
    queryFn: () => shopApi.groupBuyJoin(roundId!),
    enabled: !!roundId && mode === "customer",
  });
}

/** Only https checkouts are opened — the URL comes from the server, but never trust a scheme. */
const isWebUrl = (url: string) => /^https:\/\//i.test(url);

/**
 * Every step a member can take. Each returns the new state, written straight
 * into the cache; the catalog is refetched so the shop's teaser (and, once the
 * member is in, the round itself) catches up.
 */
export function useGroupBuyJoinActions(roundId: string) {
  const qc = useQueryClient();
  const { scope } = useShop();
  const key = shopKeys.groupBuyJoin(scope, roundId);
  const settle = (state: GroupBuyJoinState) => {
    qc.setQueryData(key, state);
    void qc.invalidateQueries({ queryKey: shopKeys.catalog(scope) });
  };
  const strip = ({ checkout: _checkout, ...state }: GroupBuyJoinStepResult): GroupBuyJoinState => state;

  const join = useMutation({ mutationFn: async () => strip(await shopApi.groupBuyJoinStep(roundId, { action: "start" })), onSuccess: settle });
  const submitForm = useMutation({
    mutationFn: async (answers: Record<string, string>) => strip(await shopApi.groupBuyJoinStep(roundId, { action: "form", answers })),
    onSuccess: settle,
  });
  const cancel = useMutation({ mutationFn: async () => strip(await shopApi.groupBuyJoinStep(roundId, { action: "cancel" })), onSuccess: settle });
  /** Opens the provider's checkout in the in-app browser; the payment counts
   *  only once its webhook arrives, so the state is simply refetched after. */
  const payOnline = useMutation({
    mutationFn: async () => {
      const res = await shopApi.groupBuyJoinStep(roundId, { action: "online" });
      if (res.checkout?.url && isWebUrl(res.checkout.url)) await WebBrowser.openBrowserAsync(res.checkout.url);
      return strip(res);
    },
    onSuccess: (state) => {
      settle(state);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const sendReceipt = useMutation({
    mutationFn: ({ file, reference, method, paidAt, signal }: { file: UploadFile; reference: string; method?: string; paidAt?: string; signal?: AbortSignal }) =>
      shopApi.sendGroupBuyReceipt(roundId, { reference, method, paidAt }, file, signal),
    onSuccess: settle,
  });
  return { join, submitForm, cancel, payOnline, sendReceipt };
}
