import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router, Stack, useLocalSearchParams, useNavigation } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import type { OrderEditRequest, OrderEditView } from "@contract";
import { OrderConflict, useEditOrder, useOrderEditView } from "@/features/orders/hooks";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { ErrorState, useOnline } from "@/ui/feedback";
import { Field } from "@/ui/inputs";
import { AppText, Button, Card, Pill, SectionLabel } from "@/ui/primitives";

/**
 * Edit a customer's order: add products, change quantities (and prices on an
 * ordinary order), remove items, fix the customer's contact details, address
 * and shipping fee. Same server engine as the website's "Edit order" panel —
 * on a confirmed order, stock follows the change. Unsaved edits are guarded.
 */

type Draft = OrderEditView["lines"][number] & { key: string; isNew: boolean; priceText: string };
type Shipping = OrderEditView["shipping"];
type Option = OrderEditView["options"][number];

const MAX_QTY = 999;
const PICKER_LIMIT = 40;
const SHIPPING_FIELDS: { key: Exclude<keyof Shipping, "fee">; label: string }[] = [
  { key: "address", label: "Street address" },
  { key: "barangay", label: "Barangay" },
  { key: "city", label: "City" },
  { key: "province", label: "Province" },
  { key: "postal", label: "Postal code" },
  { key: "country", label: "Country" },
];

const moneyText = (raw: string) => raw.replace(/[^\d.]/g, "");
const fmt = (symbol: string, n: number) => `${symbol}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

function toDrafts(view: OrderEditView): Draft[] {
  return view.lines.map((l) => ({ ...l, key: `i${l.index}`, isNew: false, priceText: String(l.price) }));
}

function buildRequest(view: OrderEditView, lines: Draft[], customer: OrderEditView["customer"], shipping: Shipping, feeText: string): OrderEditRequest {
  const priced = view.mode === "free";
  const editLines = lines.map((l) => {
    const price = priced && l.priceText.trim() !== "" ? Number(l.priceText) : undefined;
    const p = price !== undefined && Number.isFinite(price) ? { price } : {};
    return l.isNew
      ? { productId: l.productId ?? "", ...(l.variation ? { variation: l.variation } : {}), qty: l.qty, ...p }
      : { index: l.index, qty: l.qty, ...p };
  });
  return {
    expectedUpdatedAt: view.updatedAt,
    ...(view.mode !== "locked" ? { lines: editLines } : {}),
    customer,
    shipping: { ...shipping, fee: Number(feeText) || 0 },
  };
}

function isDirty(view: OrderEditView, lines: Draft[], customer: OrderEditView["customer"], shipping: Shipping, feeText: string): boolean {
  const linesDirty =
    lines.length !== view.lines.length ||
    lines.some((l, i) => l.isNew || l.index !== view.lines[i]?.index || l.qty !== view.lines[i]?.qty || Number(l.priceText) !== view.lines[i]?.price);
  const shipDirty = SHIPPING_FIELDS.some((f) => shipping[f.key] !== view.shipping[f.key]) || (Number(feeText) || 0) !== view.shipping.fee;
  const custDirty = (["name", "email", "phone"] as const).some((k) => customer[k] !== view.customer[k]);
  return linesDirty || shipDirty || custDirty;
}

function QtyStepper({ value, onChange, label, disabled }: { value: number; onChange: (n: number) => void; label: string; disabled: boolean }) {
  const t = useTheme();
  const step = (d: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    onChange(Math.max(1, Math.min(MAX_QTY, value + d)));
  };
  const btn = (icon: "remove" | "add", d: number, off: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${d < 0 ? "Decrease" : "Increase"} ${label}`}
      disabled={off}
      hitSlop={6}
      onPress={() => step(d)}
      style={[styles.stepBtn, { borderColor: t.colors.border, opacity: off ? 0.35 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={t.colors.text} />
    </Pressable>
  );
  return (
    <View style={styles.stepper} accessibilityLabel={`${label}: ${value}`}>
      {btn("remove", -1, disabled || value <= 1)}
      <AppText variant="bodyStrong" style={styles.stepValue}>{String(value)}</AppText>
      {btn("add", 1, disabled || value >= MAX_QTY)}
    </View>
  );
}

function ProductPicker({ options, symbol, onPick, onClose }: { options: Option[]; symbol: string; onPick: (o: Option) => void; onClose: () => void }) {
  const t = useTheme();
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const matches = (needle ? options.filter((o) => o.name.toLowerCase().includes(needle)) : options).slice(0, PICKER_LIMIT);
  return (
    <View style={{ gap: SPACE.sm }}>
      <Field label="Find a product" value={search} onChangeText={setSearch} placeholder="Search products" autoFocus autoCorrect={false} />
      {matches.map((o) => (
        <Pressable
          key={o.key}
          accessibilityRole="button"
          accessibilityLabel={`Add ${o.name}`}
          onPress={() => onPick(o)}
          style={({ pressed }) => [styles.option, { borderColor: t.colors.border, backgroundColor: pressed ? t.colors.surface : "transparent" }]}
        >
          {o.imageUrl ? <Image source={{ uri: o.imageUrl }} style={styles.thumb} /> : <View style={[styles.thumb, { backgroundColor: t.colors.border }]} />}
          <View style={{ flex: 1 }}>
            <AppText variant="body">{o.name}</AppText>
            <AppText variant="caption" color="muted">
              {o.stock === null ? fmt(symbol, o.price) : `${fmt(symbol, o.price)} · ${o.stock} in stock`}
            </AppText>
          </View>
          <Ionicons name="add-circle" size={24} color={t.brand.link} />
        </Pressable>
      ))}
      {matches.length === 0 ? <AppText variant="caption" color="muted">No products match.</AppText> : null}
      <Button label="Close" variant="ghost" onPress={onClose} />
    </View>
  );
}

/** Loads the editor data once, then mounts the form with it as its starting state. */
export default function EditOrderScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useOrderEditView(id ?? "");
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) return <ActivityIndicator style={{ margin: SPACE.xxl }} color={t.brand.link} />;
  return <EditOrderForm key={q.data.updatedAt} id={id ?? ""} view={q.data} />;
}

function EditOrderForm({ id, view }: { id: string; view: OrderEditView }) {
  const t = useTheme();
  const navigation = useNavigation();
  const online = useOnline();
  const save = useEditOrder(id);
  const leaving = useRef(false);

  const [lines, setLines] = useState<Draft[]>(() => toDrafts(view));
  const [customer, setCustomer] = useState<OrderEditView["customer"]>(view.customer);
  const [shipping, setShipping] = useState<Shipping>(view.shipping);
  const [feeText, setFeeText] = useState(String(view.shipping.fee));
  const [picking, setPicking] = useState(false);

  const dirty = useMemo(() => isDirty(view, lines, customer, shipping, feeText), [view, lines, shipping, feeText, customer]);

  // Guard unsaved edits: block the swipe-back and confirm any other exit.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !dirty });
    const sub = navigation.addListener("beforeRemove", (e) => {
      if (!dirty || leaving.current) return;
      e.preventDefault();
      Alert.alert("Discard changes?", "Your edits to this order haven't been saved.", [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
    return sub;
  }, [navigation, dirty]);

  const sym = view.currencySymbol;
  const linesEditable = view.mode !== "locked";
  const priceEditable = view.mode === "free";
  const subtotal = lines.reduce((s, l) => s + (Number(l.priceText) || 0) * l.qty, 0);
  const total = Math.max(0, subtotal - view.fixed.discount + (Number(feeText) || 0) + view.fixed.adminFee + view.fixed.paymentFee);

  const patch = (key: string, p: Partial<Draft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));
  const add = (opt: Option) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setLines((ls) => [
      ...ls,
      { key: `n${Date.now()}`, index: -1, isNew: true, name: opt.name, productId: opt.productId, variation: opt.variation, qty: 1, price: opt.price, priceText: String(opt.price) },
    ]);
    setPicking(false);
  };

  const leave = () => {
    leaving.current = true;
    router.back();
  };

  async function onSave() {
    if (!online) {
      Alert.alert("You're offline", "Reconnect to save. Nothing was changed.");
      return;
    }
    if (!customer.name.trim()) {
      Alert.alert("Name needed", "The customer's name can't be empty.");
      return;
    }
    try {
      await save.mutateAsync(buildRequest(view, lines, customer, shipping, feeText));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      leave();
    } catch (e) {
      if (e instanceof OrderConflict) {
        Alert.alert("This order just changed", "Someone else updated it. Review the latest version, then try again.", [{ text: "OK", onPress: leave }]);
      } else {
        Alert.alert("Couldn't save", e instanceof Error ? e.message : "Please try again.");
      }
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.colors.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: `Edit ${view.orderNumber}` }} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {view.lockReason ? (
          <Card style={{ backgroundColor: t.tone("warning").bg }}>
            <AppText variant="body" color={t.tone("warning").fg}>{view.lockReason}</AppText>
          </Card>
        ) : null}

        <SectionLabel>{`Items (${lines.length})`}</SectionLabel>
        <Card style={{ gap: SPACE.lg }}>
          {lines.map((l) => (
            <View key={l.key} style={styles.line}>
              <View style={styles.lineHead}>
                <AppText variant="bodyStrong" style={{ flex: 1 }}>{l.name}</AppText>
                {l.isNew ? <Pill tone="info" label="New" size="sm" /> : null}
                {linesEditable ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${l.name}`}
                    disabled={lines.length <= 1}
                    hitSlop={8}
                    onPress={() => remove(l.key)}
                    style={{ opacity: lines.length <= 1 ? 0.3 : 1 }}
                  >
                    <Ionicons name="trash-outline" size={20} color={t.tone("danger").fg} />
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.lineControls}>
                <QtyStepper value={l.qty} onChange={(qty) => patch(l.key, { qty })} label={`quantity of ${l.name}`} disabled={!linesEditable} />
                {priceEditable ? (
                  <View style={{ flex: 1 }}>
                    <Field label={`Price each (${sym})`} value={l.priceText} onChangeText={(v) => patch(l.key, { priceText: moneyText(v) })} keyboardType="decimal-pad" />
                  </View>
                ) : (
                  <AppText variant="caption" color="muted" style={styles.eachLabel}>{`${fmt(sym, Number(l.priceText) || 0)} each`}</AppText>
                )}
              </View>
              <AppText variant="caption" color="muted" style={{ textAlign: "right" }}>{fmt(sym, (Number(l.priceText) || 0) * l.qty)}</AppText>
            </View>
          ))}
          {lines.length <= 1 && linesEditable ? (
            <AppText variant="caption" color="faint">An order needs at least one item. To drop everything, cancel the order instead.</AppText>
          ) : null}
          {linesEditable && picking ? <ProductPicker options={view.options} symbol={sym} onPick={add} onClose={() => setPicking(false)} /> : null}
          {linesEditable && !picking ? <Button label="Add item" variant="secondary" icon="add" onPress={() => setPicking(true)} /> : null}
          {view.fixed.discount > 0 ? (
            <AppText variant="caption" color="faint">{`The discount stays at its original ${fmt(sym, view.fixed.discount)}.`}</AppText>
          ) : null}
          {view.movesStock && linesEditable ? (
            <AppText variant="caption" color="faint">This order is confirmed, so stock follows your changes: added items are deducted, removed ones go back.</AppText>
          ) : null}
        </Card>

        <SectionLabel>Customer</SectionLabel>
        <Card style={{ gap: SPACE.md }}>
          <Field label="Name" value={customer.name} onChangeText={(name) => setCustomer((c) => ({ ...c, name }))} maxLength={200} autoCapitalize="words" />
          <Field label="Email" value={customer.email} onChangeText={(email) => setCustomer((c) => ({ ...c, email }))} maxLength={200} keyboardType="email-address" autoCapitalize="none" />
          <Field label="Phone" value={customer.phone} onChangeText={(phone) => setCustomer((c) => ({ ...c, phone }))} maxLength={60} keyboardType="phone-pad" />
        </Card>

        <SectionLabel>Shipping</SectionLabel>
        <Card style={{ gap: SPACE.md }}>
          {SHIPPING_FIELDS.map((f) => (
            <Field
              key={f.key}
              label={f.label}
              value={shipping[f.key]}
              onChangeText={(v) => setShipping((s) => ({ ...s, [f.key]: v }))}
              maxLength={f.key === "address" ? 400 : 120}
            />
          ))}
          <Field label={`Shipping fee (${sym})`} value={feeText} onChangeText={(v) => setFeeText(moneyText(v))} keyboardType="decimal-pad" />
        </Card>

        <Card style={styles.totalCard}>
          <AppText variant="body" color="muted">New total</AppText>
          <AppText variant="title" style={styles.tabular}>{fmt(sym, total)}</AppText>
        </Card>
        <Button label="Save changes" icon="checkmark" loading={save.isPending} disabled={!online || !dirty} onPress={() => void onSave()} />
        <Button label="Cancel" variant="ghost" onPress={() => router.back()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACE.lg, gap: SPACE.sm, paddingBottom: SPACE.xxxl },
  line: { gap: SPACE.sm },
  lineHead: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  lineControls: { flexDirection: "row", alignItems: "flex-end", gap: SPACE.md },
  eachLabel: { flex: 1, textAlign: "right" },
  stepper: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingBottom: 6 },
  stepBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  stepValue: { minWidth: 28, textAlign: "center", fontVariant: ["tabular-nums"] },
  option: { flexDirection: "row", alignItems: "center", gap: SPACE.md, padding: SPACE.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md },
  thumb: { width: 40, height: 40, borderRadius: RADIUS.sm },
  totalCard: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: SPACE.md },
  tabular: { fontVariant: ["tabular-nums"] },
});
