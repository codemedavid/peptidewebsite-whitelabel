import { Pressable, StyleSheet, View } from "react-native";
import type { ShopRaffle } from "@shop-contract";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { AppText, Button } from "@/ui/primitives";
import { money } from "../../lib/money";
import {
  RAFFLE_GOLD,
  maxSlotsFor,
  quoteEntriesText,
  raffleNudgeText,
  raffleProgress,
  raffleRulesFor,
  slotAvailability,
  slotsAllowed,
  slotsOverText,
} from "../../lib/raffle";
import { QtyStepper } from "../ShopUI";
import { PrizeCircle } from "./PrizeCircle";
import { RulesConsent, SlotsMeter } from "./RaffleRules";

const THUMB = 44;

interface RafflePanelProps {
  /** The LIVE raffle (useLiveRaffle), or null to render nothing. */
  raffle: ShopRaffle | null;
  currency: string;
  /** Product spend only (slots excluded): the earned-ticket base. */
  productSubtotal: number;
  hasProducts: boolean;
  slots: number;
  onSlots: (n: number) => void;
  /** The raffle rules are ticked (required while slots > 0). */
  rulesAccepted: boolean;
  onRulesAccepted: (v: boolean) => void;
  /** The server quote's tickets for this order, when it has answered. */
  entries?: { earned: number; bought: number } | null;
}

/**
 * The raffle's cart/checkout panel, beside the free-shipping bar: the prize,
 * the "Add ₱X more" nudge with its progress, the slot cap meter, the slot
 * stepper, the rules tick, and the server's entry count. Every charged amount
 * stays the server quote's (which also enforces the cap).
 */
export function RafflePanel({ raffle, currency, productSubtotal, hasProducts, slots, onSlots, rulesAccepted, onRulesAccepted, entries }: RafflePanelProps) {
  const t = useTheme();
  if (!raffle) return null;
  const fmt = (n: number) => money(n, currency);
  const progress = raffleProgress(raffle, productSubtotal);
  const canBuy = slotsAllowed(raffle, hasProducts);
  if (!progress && !canBuy) return null;
  const prize = raffle.prizes[0];
  const nudge = raffleNudgeText(raffle, progress, fmt);
  const entriesLine = entries ? quoteEntriesText(raffle.title, entries) : null;
  const pct = progress ? Math.round(progress.fraction * 100) : 0;
  const availability = slotAvailability(raffle);
  const maxSlots = maxSlotsFor(raffle);
  const showSlots = canBuy && !(maxSlots === 0 && slots === 0);
  const over = slots > maxSlots ? slotsOverText(maxSlots) : null;

  return (
    <View accessibilityLabel={raffle.title} style={[styles.box, { backgroundColor: t.colors.surfaceAlt, borderColor: RAFFLE_GOLD }]}>
      <View style={styles.head}>
        <PrizeCircle image={prize?.image} size={THUMB} label={prize ? `Prize: ${prize.name}` : undefined} />
        <View style={styles.headText}>
          <AppText variant="overline" color="muted">{raffle.title}</AppText>
          <AppText variant="label">{nudge}</AppText>
          {progress ? (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Progress to your next raffle entry"
              accessibilityValue={{ min: 0, max: 100, now: pct }}
              style={[styles.track, { backgroundColor: t.colors.border }]}
            >
              <View style={[styles.fill, { width: `${pct}%`, backgroundColor: RAFFLE_GOLD }]} />
            </View>
          ) : null}
        </View>
      </View>
      {availability ? <SlotsMeter availability={availability} /> : null}
      {showSlots ? (
        <View style={styles.slots}>
          <AppText variant="body" color="muted" style={styles.slotText}>
            {`${slots > 0 ? "Extra raffle slots" : "Want another chance?"} ${fmt(raffle.slotPrice)} per slot`}
          </AppText>
          {slots > 0 ? (
            <QtyStepper compact min={0} value={slots} max={maxSlots} onChange={onSlots} label="Raffle slots" />
          ) : (
            <Button
              variant="secondary"
              icon="add"
              label="Buy a slot"
              accessibilityHint={`Adds one raffle slot for ${fmt(raffle.slotPrice)}`}
              onPress={() => onSlots(1)}
              style={styles.buy}
            />
          )}
        </View>
      ) : null}
      {over ? (
        <View accessibilityLiveRegion="polite" style={[styles.over, { backgroundColor: t.tone("warning").bg }]}>
          <AppText variant="label" color={t.tone("warning").fg} style={styles.slotText}>{over.message}</AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={over.action}
            hitSlop={8}
            onPress={() => onSlots(maxSlots)}
            style={({ pressed }) => [styles.fix, pressed ? { opacity: 0.6 } : null]}
          >
            <AppText variant="label" color="link" style={styles.bold}>{over.action}</AppText>
          </Pressable>
        </View>
      ) : null}
      {slots > 0 ? <RulesConsent rules={raffleRulesFor(raffle)} accepted={rulesAccepted} onAccepted={onRulesAccepted} /> : null}
      {entriesLine ? (
        <View accessibilityLiveRegion="polite">
          <AppText variant="caption" color="muted">{entriesLine}</AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: SPACE.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACE.md },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  headText: { flex: 1, gap: SPACE.xs },
  track: { height: 6, borderRadius: RADIUS.pill, overflow: "hidden", marginTop: 2 },
  fill: { height: "100%", borderRadius: RADIUS.pill },
  slots: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  slotText: { flex: 1 },
  buy: { minHeight: 40, paddingHorizontal: SPACE.md },
  over: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, padding: SPACE.sm, borderRadius: RADIUS.md },
  fix: { minHeight: 32, justifyContent: "center", paddingHorizontal: SPACE.xs },
  bold: { fontWeight: "700" },
});
