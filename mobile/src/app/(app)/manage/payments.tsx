import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Stack } from "expo-router";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { removeRows, toggleActive, useCollection, type ListOp } from "@/features/admin/setup/data";
import { ImageField } from "@/features/admin/setup/ImageField";
import { qrphFeePercent, newId, str, type Row } from "@/features/admin/setup/rules";
import { SEED_PAYMENT_METHODS } from "@/features/admin/setup/seeds";
import { EditorSheet, Hint, ItemCard, ListPage, Loadable, ToggleRow, confirmDelete } from "@/features/admin/setup/ui";
import { Field } from "@/ui/inputs";
import { Pill } from "@/ui/primitives";

/**
 * The website's Payment Methods (AdminPaymentMethods → savePaymentMethodsAction).
 * Like the web, every add / edit / toggle / delete saves the whole list at once.
 * The QR PH tag is only offered when the store is entitled to the QR PH fee —
 * but a tag already saved is never cleared while the feature is off.
 */
export default function PaymentsScreen() {
  const list = useCollection("paymentMethods", "savePaymentMethodsAction", SEED_PAYMENT_METHODS, "payment methods");
  const [editing, setEditing] = useState<{ row: Row; isNew: boolean } | null>(null);

  return (
    <>
      <Stack.Screen options={{ title: "Payment methods" }} />
      <Loadable query={list.brand}>
        {(brand) => {
          // Default-OFF feature: anything but a literal true is "not entitled".
          const qrphEntitled = brand.qrphFeeEntitled === true;
          // Same hide-don't-clear rule for the Paid Access join-fee tag and the market ticks.
          const paidAccessEntitled = (brand.groupBuyCaps as { paidAccess?: unknown } | undefined)?.paidAccess === true;
          const dualMarket = brand.dualMarket === true;
          const startAdd = () =>
            setEditing({
              row: { id: newId("pm"), name: "", number: "", account: "", qrImage: "", order: list.items.length + 1, active: true },
              isNew: true,
            });
          return (
            <>
              <ListPage
                intro="How customers pay you. Active methods are offered at checkout with the account details and QR code you add here."
                addLabel="Add payment method"
                onAdd={startAdd}
                isEmpty={list.items.length === 0}
                empty={{ icon: "card-outline", title: "No payment methods yet.", action: "Add your first method" }}
                refreshing={list.brand.isRefetching}
                onRefresh={() => void list.brand.refetch()}
              >
                {list.items.map((m) => (
                  <ItemCard
                    key={str(m.id)}
                    title={str(m.name) || "Untitled"}
                    leading={<QrThumb uri={str(m.qrImage)} />}
                    lines={[str(m.number), `Account: ${str(m.account) || "—"}`, `ID: ${str(m.id)} · Order: #${String(m.order ?? "")}`]}
                    badges={
                      <>
                        {qrphEntitled && m.qrph === true ? (
                          <Pill tone="info" size="sm" icon="qr-code-outline" label={`QR PH · ${qrphFeePercent(m)}%`} />
                        ) : null}
                        {paidAccessEntitled && m.paidAccess === true ? <Pill tone="info" size="sm" icon="people-outline" label="Join fee" /> : null}
                        {dualMarket ? <Pill tone="neutral" size="sm" label={marketsLabel(m)} /> : null}
                      </>
                    }
                    active={m.active === true}
                    disabled={list.saving}
                    onToggle={() => void list.apply(toggleActive(m.id))}
                    onEdit={() => setEditing({ row: m, isNew: false })}
                    onDelete={() =>
                      confirmDelete("Delete this payment method?", () => void list.apply(removeRows(new Set([m.id]))))
                    }
                  />
                ))}
              </ListPage>
              {editing ? (
                <MethodEditor
                  key={str(editing.row.id)}
                  initial={editing.row}
                  isNew={editing.isNew}
                  qrphEntitled={qrphEntitled}
                  paidAccessEntitled={paidAccessEntitled}
                  dualMarket={dualMarket}
                  currency={str(brand.currency) || "₱"}
                  saving={list.saving}
                  onCancel={() => setEditing(null)}
                  onSave={async (row) => {
                    if (await list.apply(saveMethod(row))) setEditing(null);
                  }}
                />
              ) : null}
            </>
          );
        }}
      </Loadable>
    </>
  );
}

/** Replace the edited method on the server's current list, or append a new one at the end. */
const saveMethod =
  (row: Row): ListOp =>
  (list) =>
    list.some((r) => r.id === row.id)
      ? list.map((r) => (r.id === row.id ? { ...r, ...row } : r))
      : [...list, { ...row, order: list.length + 1 }];

function QrThumb({ uri }: { uri: string }) {
  const t = useTheme();
  return (
    <View style={[styles.thumb, { backgroundColor: t.colors.surfaceAlt, borderColor: t.colors.border }]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityIgnoresInvertColors />
      ) : (
        <Ionicons name="card-outline" size={22} color={t.colors.textMuted} />
      )}
    </View>
  );
}

function MethodEditor({
  initial,
  isNew,
  qrphEntitled,
  paidAccessEntitled,
  dualMarket,
  currency,
  saving,
  onCancel,
  onSave,
}: {
  initial: Row;
  isNew: boolean;
  qrphEntitled: boolean;
  paidAccessEntitled: boolean;
  dualMarket: boolean;
  currency: string;
  saving: boolean;
  onCancel: () => void;
  onSave: (row: Row) => void;
}) {
  const [name, setName] = useState(str(initial.name));
  const [number, setNumber] = useState(str(initial.number));
  const [account, setAccount] = useState(str(initial.account));
  const [qrImage, setQrImage] = useState(str(initial.qrImage));
  const [qrph, setQrph] = useState(initial.qrph === true);
  const [rate, setRate] = useState(String(qrphFeePercent(initial)));
  const rateValid = rate.trim() !== "" && Number.isFinite(Number(rate)) && Number(rate) >= 0 && Number(rate) <= 100;
  const [paidAccess, setPaidAccess] = useState(initial.paidAccess === true);
  const [markets, setMarkets] = useState(() => methodMarkets(initial));

  const canSave = !!name.trim() && !!number.trim() && !!account.trim() && (!qrph || rateValid);
  const dirty =
    name !== str(initial.name) ||
    number !== str(initial.number) ||
    account !== str(initial.account) ||
    qrImage !== str(initial.qrImage) ||
    qrph !== (initial.qrph === true) ||
    rate !== String(qrphFeePercent(initial)) ||
    paidAccess !== (initial.paidAccess === true) ||
    JSON.stringify(markets) !== JSON.stringify(methodMarkets(initial));

  return (
    <EditorSheet
      visible
      title={isNew ? "Add Payment Method" : "Edit Payment Method"}
      canSave={canSave}
      dirty={dirty}
      saving={saving}
      onCancel={onCancel}
      // Every other key on the row (id, order, active, anything newer) rides through.
      onSave={() =>
        onSave({
          ...initial,
          name,
          number,
          account,
          qrImage,
          qrph,
          ...(qrph && rateValid ? { qrphFeePercent: Number(rate) } : {}),
          paidAccess,
          // Untouched (Local only) stays unset, as on the website.
          markets: normalizeMethodMarkets(markets),
        })
      }
    >
      <Field label="Payment Method Name *" value={name} onChangeText={setName} placeholder="e.g., GCash, Maya, Bank Transfer" />
      <Field
        label="Account Number/Phone *"
        value={number}
        onChangeText={setNumber}
        placeholder="09XX XXX XXXX or Account: 1234-5678-9012"
      />
      <Field label="Account Name *" value={account} onChangeText={setAccount} placeholder="ACCOUNT NAME" autoCapitalize="characters" />
      {dualMarket ? (
        <>
          <ToggleRow label={`Show in the Local cart (${currency})`} value={markets.local} onChange={(local) => setMarkets((m) => ({ ...m, local }))} />
          <ToggleRow
            label="Show in the International cart (USD)"
            value={markets.international && !qrph}
            disabled={qrph}
            onChange={(international) => setMarkets((m) => ({ ...m, international }))}
          />
          <Hint tone={!markets.local && !markets.international ? "warning" : undefined}>
            {`Each cart checks out with its own payment methods, e.g. GCash for Local, PayPal or a USD bank account for International.${
              qrph ? " QR PH is a peso payment, so it's Local only." : ""
            }${!markets.local && !markets.international ? " Tick at least one, or no shopper will see this method." : ""}`}
          </Hint>
        </>
      ) : null}
      {paidAccessEntitled ? (
        <ToggleRow
          label="Group buy join fee only (Paid Access)"
          hint="Shown only on a group buy's join payment step, never at checkout. If no method is tagged, the join step shows your checkout methods."
          value={paidAccess}
          onChange={setPaidAccess}
        />
      ) : null}
      {qrphEntitled ? (
        <ToggleRow
          label="QR PH account"
          hint="Add a processing fee when customers pay with this method."
          value={qrph}
          onChange={setQrph}
        />
      ) : null}
      {qrphEntitled && qrph ? (
        <>
          <Field label="Processing fee (%)" value={rate} onChangeText={setRate} />
          <Hint tone={rateValid ? undefined : "warning"}>
            {rateValid ? "Added to the order total. Set 0 to charge no fee." : "Enter a percentage between 0 and 100."}
          </Hint>
        </>
      ) : null}
      <ImageField
        kind="payment-qr"
        label="QR Code Image (Optional)"
        hint="Upload a QR code image or paste an image URL. If upload fails, you can use the URL field below."
        value={qrImage}
        onChange={setQrImage}
      />
      <Field
        label="Or enter image URL"
        value={qrImage.startsWith("data:") ? "" : qrImage}
        onChangeText={setQrImage}
        placeholder="https://example.com/image.jpg"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
    </EditorSheet>
  );
}

const styles = StyleSheet.create({
  thumb: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginRight: SPACE.xs,
  },
});

// src/lib/storefront/intl-market.ts methodMarkets / normalizeMethodMarkets / methodSellsIn (copied).
type MethodMarkets = { local: boolean; international: boolean };
function methodMarkets(m: Row): MethodMarkets {
  const x = (m.markets ?? {}) as Partial<MethodMarkets>;
  return { local: x.local !== false, international: x.international === true };
}
/** Persists only a non-default choice, so untouched methods stay untouched. */
function normalizeMethodMarkets(m: MethodMarkets): MethodMarkets | undefined {
  return m.local && !m.international ? undefined : m;
}
function marketsLabel(m: Row): string {
  const ticks = methodMarkets(m);
  const list = [ticks.local && "Local", ticks.international && m.qrph !== true && "International"].filter(Boolean);
  return list.length ? list.join(" + ") : "Hidden";
}
