import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { AppText } from "@/ui/primitives";
import { RAFFLE_GOLD, raffleInk, slotsMeter, type SlotAvailability } from "../../lib/raffle";

const CHECK_TARGET = 44;
const METER_HEIGHT = 8;

/** "Only 250 slots available · 183 slots left" with a gold fill (taken / total). */
export function SlotsMeter({ availability }: { availability: SlotAvailability }) {
  const t = useTheme();
  const m = slotsMeter(availability);
  // Sold out: grey bar and status, so the raffle reads as closed.
  const soldOut = availability.left === 0;
  return (
    <View style={styles.meter}>
      <View style={styles.meterText}>
        <AppText variant="label" style={styles.bold}>{m.headline}</AppText>
        <AppText variant="label" color={soldOut ? "muted" : raffleInk(t.scheme)} style={styles.bold}>{m.status}</AppText>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={`Raffle slots filled. ${m.status}`}
        accessibilityValue={{ min: 0, max: availability.total, now: m.taken }}
        style={[styles.track, { backgroundColor: t.colors.border }]}
      >
        <View style={[styles.fill, { width: `${Math.round(m.fraction * 100)}%`, backgroundColor: soldOut ? t.colors.textFaint : RAFFLE_GOLD }]} />
      </View>
    </View>
  );
}

/** The small centered note by Checkout / Place order while the rules are unticked. */
export function RulesHint() {
  return (
    <View accessibilityLiveRegion="polite">
      <AppText variant="caption" color="muted" style={styles.center}>Tick the raffle rules above to continue.</AppText>
    </View>
  );
}

/** App Store Review Guideline 5.3.2: in-app raffle rules must say Apple is not
 *  a sponsor. App-only, so it rides every rules list rather than the store's copy. */
const APPLE_DISCLAIMER = "Apple is not a sponsor of this raffle and is not involved in it in any way.";

/** A bulleted rules list, always ending with the Apple disclaimer. */
export function RulesList({ rules }: { rules: readonly string[] }) {
  return (
    <View accessibilityRole="list" style={styles.list}>
      {[...rules, APPLE_DISCLAIMER].map((rule) => (
        <View key={rule} style={styles.bulletRow}>
          <AppText variant="body" color="muted">{"•"}</AppText>
          <AppText variant="body" color="muted" style={styles.flex}>{rule}</AppText>
        </View>
      ))}
    </View>
  );
}

interface RulesConsentProps {
  rules: readonly string[];
  accepted: boolean;
  onAccepted: (v: boolean) => void;
}

/** "Read the raffle rules" (collapsible) and the "I agree" checkbox. */
export function RulesConsent({ rules, accepted, onAccepted }: RulesConsentProps) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.consent}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Read the raffle rules"
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.toggle, pressed ? styles.pressed : null]}
      >
        <AppText variant="label" color="link">Read the raffle rules</AppText>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={t.brand.link} />
      </Pressable>
      {open ? <RulesList rules={rules} /> : null}
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: accepted }}
        accessibilityLabel="I have read and agree to the raffle rules."
        onPress={() => {
          void Haptics.selectionAsync().catch(() => undefined);
          onAccepted(!accepted);
        }}
        style={({ pressed }) => [styles.check, pressed ? styles.pressed : null]}
      >
        <Ionicons name={accepted ? "checkbox" : "square-outline"} size={24} color={accepted ? RAFFLE_GOLD : t.colors.textMuted} />
        <AppText variant="label" style={styles.flex}>I have read and agree to the raffle rules.</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  meter: { gap: SPACE.xs },
  meterText: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: SPACE.sm, flexWrap: "wrap" },
  bold: { fontWeight: "700" },
  track: { height: METER_HEIGHT, borderRadius: RADIUS.pill, overflow: "hidden" },
  fill: { height: "100%", borderRadius: RADIUS.pill },
  list: { gap: SPACE.xs },
  bulletRow: { flexDirection: "row", gap: SPACE.sm },
  flex: { flex: 1 },
  consent: { gap: SPACE.xs },
  toggle: { flexDirection: "row", alignItems: "center", gap: SPACE.xs, minHeight: CHECK_TARGET, alignSelf: "flex-start" },
  check: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: CHECK_TARGET },
  pressed: { opacity: 0.6 },
  center: { textAlign: "center" },
});
