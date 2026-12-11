import { useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { router, Stack } from "expo-router";
import * as Haptics from "expo-haptics";
import type { ShopCatalog } from "@shop-contract";
import { ApiError } from "@/api/client";
import { useSignedIn } from "@/auth/SessionProvider";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { EmptyState, OfflineBanner, SkeletonList, useOnline } from "@/ui/feedback";
import { AppText, Button } from "@/ui/primitives";
import { useCartRows, useCartSlots, useCatalog, useLiveRaffle, usePlaceOrder, useQuote } from "../hooks";
import { buyableLines } from "../lib/cart";
import {
  checkoutError,
  emptyForm,
  isPayLater,
  isSlotOnly,
  newAttemptId,
  orderRequest,
  pickCourier,
  proofRequired,
  quoteRequest,
  withDefaults,
  type CheckoutForm,
} from "../lib/checkout";
import { money } from "../lib/money";
import { productSpend } from "../lib/raffle";
import { useShop } from "../ShopProvider";
import { ContactSection, DeliverySection, NoteSection, PromoSection } from "./CheckoutSections";
import { OrderSummary } from "./OrderSummary";
import { PromoMeter } from "./PromoMeter";
import { PaymentSection } from "./PaymentSection";
import { PayLaterSection } from "./PayLaterSection";
import { RafflePanel } from "./raffle/RafflePanel";
import { RulesHint } from "./raffle/RaffleRules";
import { CatalogError, ClosedBanner } from "./ShopStates";
import { FormSection, Notice } from "./ShopUI";

/** Checkout (signed-in customers): contact, delivery, payment, promo, note, the server's totals, Place order. */
export function CheckoutScreen() {
  const t = useTheme();
  const q = useCatalog();
  const title = <Stack.Screen options={{ title: "Checkout" }} />;
  if (q.isPending) return <View style={{ flex: 1, backgroundColor: t.colors.bg }}>{title}<SkeletonList rows={4} /></View>;
  if (q.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
        {title}
        <CatalogError error={q.error} storeName={t.brand.name} onRetry={() => void q.refetch()} />
      </View>
    );
  }
  return (
    <>
      {title}
      <CheckoutBody catalog={q.data} />
    </>
  );
}

function CheckoutBody({ catalog }: { catalog: ShopCatalog }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const { me } = useSignedIn();
  const shop = useShop();
  const rows = useCartRows(catalog);
  const lines = useMemo(() => buyableLines(rows), [rows]);
  const raffle = useLiveRaffle(catalog.raffle);
  const slots = useCartSlots(raffle, lines.length > 0);
  // Raffle slots with no products: nothing ships (no courier, no address).
  const slotOnly = isSlotOnly(lines, slots);
  const checkout = catalog.checkout;
  const currency = catalog.store.currency;
  const [draft, setForm] = useState<CheckoutForm>(() => emptyForm(isGuestActor(me.actor) ? { name: "", email: "" } : { name: me.actor.displayName, email: me.actor.email }));
  // The only courier / area / method is pre-picked — derived, so a catalog
  // refresh under an open checkout keeps the picks valid.
  const form = withDefaults(draft, checkout);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // One idempotency key for this checkout: every retry of "Place order" reuses it.
  const attemptId = useRef(newAttemptId());
  const place = usePlaceOrder();
  const quote = useQuote(lines.length > 0 || slots > 0 ? quoteRequest(lines, form, undefined, slots) : null);

  const set = (patch: Partial<CheckoutForm>) => {
    setSubmitError(null);
    setForm((f) => ({ ...f, ...patch }));
  };

  if (lines.length === 0 && slots === 0 && !place.isSuccess) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
        <EmptyState icon="bag-outline" title="Nothing to check out" body="Your cart is empty, or its items can't be ordered right now." action={{ label: "Back to cart", onPress: () => router.back() }} />
      </View>
    );
  }

  // Pay-after-close group buy: no payment step, the invoice comes at close.
  const payLater = isPayLater(quote.data, catalog.groupBuy, lines);
  const formError = checkoutError(form, checkout, payLater, slotOnly);
  const quoteError = quote.isError ? quote.error.message : null;
  const promoError = form.promoCode && quoteError ? quoteError : null;
  // Buying raffle slots needs the rules ticked first.
  const needsRules = slots > 0 && !shop.raffleRulesAccepted;
  const canPlace = !needsRules && catalog.open && online && !formError && !!quote.data && !quote.isStale && !quoteError && !place.isPending;

  function submit() {
    if (!quote.data || formError) {
      setSubmitError(formError);
      return;
    }
    setSubmitError(null);
    place.mutate(orderRequest(attemptId.current, lines, form, checkout, quote.data, payLater, slots), {
      onSuccess: ({ order }) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        shop.clear();
        router.replace({ pathname: "/order-placed", params: { number: order.orderNumber } });
      },
      onError: (e) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
        const offline = e instanceof ApiError && (e.code === "network" || e.code === "timeout");
        setSubmitError(offline ? `${e.message} Tap Place order again. You won't be charged twice.` : e.message);
        // Fees or stock may have moved: refresh the numbers the shopper sees.
        void quote.refetch();
      },
    });
  }

  const verb = payLater ? (quote.data?.invoice?.addOn ? "Add to my order" : "Place order") : "Place order";
  const buttonLabel = quote.data && !quote.isStale ? `${verb} · ${money(quote.data.total, currency)}` : verb;
  const hint = !catalog.open ? "The shop is closed right now." : !online ? "You're offline." : formError;

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <OfflineBanner />
      <KeyboardAwareScrollView bottomOffset={SPACE.xl} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {!catalog.open ? <ClosedBanner message={catalog.closedMessage} /> : null}
        {checkout.title || checkout.note ? (
          <View style={[styles.note, { backgroundColor: t.colors.surfaceAlt }]}>
            {checkout.title ? <AppText variant="heading">{checkout.title}</AppText> : null}
            {checkout.note ? <AppText variant="body" color="muted">{checkout.note}</AppText> : null}
          </View>
        ) : null}
        <ContactSection form={form} set={set} />
        {slotOnly ? null : <DeliverySection form={form} set={set} onCourier={(id) => { setSubmitError(null); setForm((f) => pickCourier(withDefaults(f, checkout), checkout, id)); }} checkout={checkout} currency={currency} />}
        {payLater ? (
          <PayLaterSection
            roundName={quote.data?.invoice?.roundName || catalog.groupBuy?.name || ""}
            shippingFee={catalog.groupBuy?.invoice?.shippingFee ?? 0}
            addOn={quote.data?.invoice?.addOn === true}
            currency={currency}
          />
        ) : (
          <PaymentSection
            checkout={checkout}
            methodId={form.paymentMethodId}
            onMethod={(paymentMethodId) => set({ paymentMethodId })}
            proofUrl={form.proofUrl}
            onProof={(proofUrl) => set({ proofUrl })}
            proofRequired={proofRequired(checkout)}
          />
        )}
        <PromoSection
          applied={form.promoCode}
          error={promoError}
          onApply={(promoCode) => set({ promoCode })}
          auto={quote.data?.autoApplied && quote.data.discount ? { code: quote.data.discount.code, saved: money(quote.data.discount.amount, currency) } : null}
        />
        {checkout.customerNoteEnabled ? (
          <NoteSection label={checkout.customerNoteLabel} value={form.customerNote} onChange={(customerNote) => set({ customerNote })} />
        ) : null}
        <FormSection title="Order summary">
          {slotOnly ? null : <PromoMeter currency={currency} vouchers={quote.data?.vouchers} freeShipping={quote.data?.freeShipping} />}
          <RafflePanel
            raffle={raffle}
            currency={currency}
            productSubtotal={quote.data ? productSpend(quote.data.items) : 0}
            hasProducts={lines.length > 0}
            slots={slots}
            onSlots={shop.setRaffleSlots}
            rulesAccepted={shop.raffleRulesAccepted}
            onRulesAccepted={shop.setRaffleRulesAccepted}
            entries={quote.isStale ? null : quote.data?.raffle}
          />
          {quote.data ? (
            <OrderSummary
              totals={quote.data}
              currency={currency}
              updating={quote.isStale}
              shippingPending={!slotOnly && checkout.couriers.length > 0 && !form.courierId}
              noShipping={slotOnly}
              invoice={quote.data.invoice ?? null}
            />
          ) : quoteError ? null : (
            <AppText variant="body" color="muted">Working out your total…</AppText>
          )}
          {quoteError && !promoError ? <Notice tone="danger" icon="alert-circle">{quoteError}</Notice> : null}
          {promoError ? <Notice tone="danger" icon="pricetag-outline">{`Promo code: ${promoError}`}</Notice> : null}
        </FormSection>
      </KeyboardAwareScrollView>
      <View style={[styles.bar, { paddingBottom: insets.bottom + SPACE.md, backgroundColor: t.colors.surface, borderTopColor: t.colors.border }]}>
        {submitError ? (
          <Notice tone="danger" icon="alert-circle">{submitError}</Notice>
        ) : needsRules ? (
          <RulesHint />
        ) : hint ? (
          <View accessibilityLiveRegion="polite"><AppText variant="caption" color="muted">{hint}</AppText></View>
        ) : null}
        <Button label={buttonLabel} icon="lock-closed-outline" loading={place.isPending} disabled={!canPlace} onPress={submit} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACE.lg, gap: SPACE.lg, paddingBottom: SPACE.xxxl },
  note: { padding: SPACE.lg, borderRadius: RADIUS.lg, gap: SPACE.xs },
  bar: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.md, borderTopWidth: StyleSheet.hairlineWidth, gap: SPACE.sm },
});

/** A guest has no name or email on file — "Guest" must never prefill the form. */
function isGuestActor(actor: { kind: string; guest?: boolean }): boolean {
  return actor.kind === "customer" && actor.guest === true;
}
