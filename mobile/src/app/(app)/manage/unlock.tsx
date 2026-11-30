import { useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSignedIn } from "@/auth/SessionProvider";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { callAction, useRefreshAdmin } from "@/features/admin/account/data";
import { fmtPesos, isHostedUrl } from "@/features/admin/account/rules";
import { Notice, RadioRow, Thumb } from "@/features/admin/account/ui";
import { success } from "@/features/admin/setup/data";
import { ImageField } from "@/features/admin/setup/ImageField";
import { FormPage, Hint, Loadable, Section } from "@/features/admin/setup/ui";
import { useOnline } from "@/ui/feedback";
import { AppText, Button } from "@/ui/primitives";

/**
 * Unlock Features (website: AdminUnlocks). Locked add-ons picked for this
 * store, each with a one-time price. Pay → "I've paid" files a pending request
 * → send the server-built WhatsApp message with the receipt. The feature turns
 * on when the platform approves it. Owner-only (the actions refuse staff).
 */

type Offer = {
  key: string;
  label: string;
  reason: string;
  priceCents: number;
  pending: boolean;
  bestFit: boolean;
};
type PayMethod = { id: string; method: string; account: string; number: string; note: string; qrUrl: string };
type UnlockContext = { offers: Offer[]; methods: PayMethod[]; businessName: string; whatsappDisplay: string };
type Handoff = { whatsappMessage: string; whatsappUrl: string; whatsappDisplay: string };

export default function UnlockScreen() {
  const { key } = useLocalSearchParams<{ key?: string }>();
  const { scope } = useSignedIn();
  const ctx = useQuery({
    queryKey: ["admin", scope, "unlock"],
    queryFn: () => callAction<UnlockContext>("getUnlockContextAction"),
  });
  const [picked, setPicked] = useState<string | null>(typeof key === "string" ? key : null);
  const [handoff, setHandoff] = useState<{ offer: Offer; data: Handoff } | null>(null);

  return (
    <>
      <Stack.Screen options={{ title: "Unlock Features" }} />
      <Loadable query={ctx}>
        {(c) => {
          if (handoff) return <Done offer={handoff.offer} handoff={handoff.data} />;
          const offer = c.offers.find((o) => o.key === picked && !o.pending);
          if (offer) {
            return <Pay ctx={c} offer={offer} onBack={() => setPicked(null)} onPaid={(data) => setHandoff({ offer, data })} />;
          }
          return <Offers ctx={c} onPick={setPicked} />;
        }}
      </Loadable>
    </>
  );
}

function Offers({ ctx, onPick }: { ctx: UnlockContext; onPick: (key: string) => void }) {
  if (ctx.offers.length === 0) {
    return (
      <FormPage>
        <Notice tone="success" icon="checkmark-circle-outline">
          {"You're all set. Your store already has every feature that fits how you sell right now."}
        </Notice>
      </FormPage>
    );
  }
  return (
    <FormPage>
      <Hint>Picked for your store based on how you sell. Pay once, keep it for good.</Hint>
      {ctx.offers.map((o) => (
        <LockedCard key={o.key} offer={o} onPress={() => onPick(o.key)} />
      ))}
    </FormPage>
  );
}

/** A frosted "locked" card: faded mock bars behind a veil, lock on top. */
function LockedCard({ offer, onPress }: { offer: Offer; onPress: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { borderColor: t.colors.border, backgroundColor: t.colors.surface }]}>
      <View style={[styles.preview, { backgroundColor: t.colors.surfaceAlt }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.bars}>
          {[40, 65, 50, 85, 70, 95].map((h, i) => (
            <View key={i} style={[styles.bar, { height: `${h}%`, backgroundColor: t.brand.primary }]} />
          ))}
        </View>
        <View style={[StyleSheet.absoluteFill, styles.veil, { backgroundColor: t.colors.surfaceAlt }]} />
        <Ionicons name="lock-closed" size={26} color={t.colors.text} />
      </View>
      <View style={styles.body}>
        {offer.bestFit ? (
          <AppText variant="caption" style={{ color: t.brand.link, fontWeight: "700" }}>
            Best fit for your store
          </AppText>
        ) : null}
        <AppText variant="bodyStrong">{offer.label}</AppText>
        <AppText variant="caption" color="muted">
          {offer.reason}
        </AppText>
        <Button
          label={offer.pending ? "Payment in review" : `Unlock for ${fmtPesos(offer.priceCents)}`}
          icon={offer.pending ? "hourglass-outline" : "lock-open-outline"}
          disabled={offer.pending}
          onPress={onPress}
        />
      </View>
    </View>
  );
}

function Pay({ ctx, offer, onBack, onPaid }: { ctx: UnlockContext; offer: Offer; onBack: () => void; onPaid: (h: Handoff) => void }) {
  const online = useOnline();
  const refreshAdmin = useRefreshAdmin();
  const [method, setMethod] = useState(ctx.methods[0]?.method ?? "");
  const [proofUrl, setProofUrl] = useState("");

  const submit = useMutation({
    mutationFn: () => callAction<Handoff>("submitFeatureUnlockAction", { key: offer.key, payMethod: method, proofUrl }),
    onSuccess: (data) => {
      success();
      refreshAdmin();
      onPaid(data);
    },
    onError: (e) => Alert.alert("Couldn't send", e.message),
  });

  return (
    <FormPage>
      <Pressable accessibilityRole="button" onPress={onBack} hitSlop={8}>
        <AppText variant="caption" color="muted">{"‹ All features"}</AppText>
      </Pressable>
      <Section title={offer.label}>
        <AppText variant="caption" color="muted">{offer.reason}</AppText>
        <AppText variant="bodyStrong">{`One-time payment · ${fmtPesos(offer.priceCents)}`}</AppText>
        <Hint>No monthly fee. Once we confirm your payment it stays on for good.</Hint>
      </Section>

      <Section title="1. Pay to any of these">
        {ctx.methods.length === 0 ? (
          <Notice tone="warning" icon="alert-circle-outline">
            {`Message us on WhatsApp at ${ctx.whatsappDisplay} for payment details.`}
          </Notice>
        ) : (
          <View accessibilityRole="radiogroup" accessibilityLabel="Payment method" style={{ gap: SPACE.sm }}>
            {ctx.methods.map((m) => {
              const selected = method === m.method;
              const sub = [m.account, m.number && `· ${m.number}`, m.note && `· ${m.note}`].filter(Boolean).join(" ");
              return (
                <RadioRow key={m.id} selected={selected} title={m.method} sub={sub || undefined} onPress={() => setMethod(m.method)}>
                  {selected && m.qrUrl ? <Thumb uri={m.qrUrl} label={`${m.method} QR`} size={160} /> : null}
                </RadioRow>
              );
            })}
          </View>
        )}
      </Section>

      <Section title="2. Proof of payment (optional)">
        <ImageField
          label="Receipt"
          value={proofUrl}
          onChange={(url) => setProofUrl(url)}
          validate={(url) => (isHostedUrl(url) ? null : "This store can't host images yet. Send the receipt on WhatsApp instead.")}
          previewAspect={3 / 4}
        />
        <Hint>Or send it on WhatsApp in the next step.</Hint>
      </Section>

      <Button
        label={submit.isPending ? "Sending…" : `I've paid ${fmtPesos(offer.priceCents)}`}
        icon="checkmark-circle-outline"
        loading={submit.isPending}
        disabled={submit.isPending || !online || (!method && ctx.methods.length > 0)}
        onPress={() => submit.mutate()}
      />
    </FormPage>
  );
}

function Done({ offer, handoff }: { offer: Offer; handoff: Handoff }) {
  const t = useTheme();
  const copy = async () => {
    await Clipboard.setStringAsync(handoff.whatsappMessage);
    success();
    Alert.alert("Copied", "Paste it in WhatsApp and attach your receipt.");
  };
  return (
    <FormPage>
      <Section title="Last step: send us your proof on WhatsApp">
        <AppText variant="caption" color="muted">
          {`Send this to ${handoff.whatsappDisplay} on WhatsApp with your receipt. We'll switch on ${offer.label} as soon as we confirm it.`}
        </AppText>
        <View style={[styles.message, { borderColor: t.colors.border, backgroundColor: t.colors.surfaceAlt }]}>
          <AppText selectable>{handoff.whatsappMessage}</AppText>
        </View>
        <Button label="Copy message" icon="copy-outline" variant="secondary" onPress={() => void copy()} />
        <Button
          label="Open WhatsApp"
          icon="logo-whatsapp"
          onPress={() => void Linking.openURL(handoff.whatsappUrl).catch(() => Alert.alert("WhatsApp isn't available", "Copy the message and send it from your phone."))}
        />
      </Section>
    </FormPage>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS.lg, overflow: "hidden", marginBottom: SPACE.md },
  preview: { height: 96, alignItems: "center", justifyContent: "center" },
  bars: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row", alignItems: "flex-end", gap: 6, padding: 14, opacity: 0.35 },
  bar: { flex: 1, borderRadius: 4 },
  veil: { opacity: 0.55 },
  body: { padding: SPACE.md, gap: SPACE.sm },
  message: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACE.md },
});
