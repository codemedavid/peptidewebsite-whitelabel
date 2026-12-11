import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ShopRaffle } from "@shop-contract";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE, TOUCH } from "@/theme/tokens";
import { AppText, Button } from "@/ui/primitives";
import { money } from "../../lib/money";
import { RAFFLE_GOLD, RAFFLE_GOLD_INK, howToJoin, prizeNamesLine, rafflePhotos, raffleRulesFor, slotAvailability } from "../../lib/raffle";
import { PrizeCarousel, PrizeViewer } from "./PrizeCarousel";
import { RulesList, SlotsMeter } from "./RaffleRules";

interface RaffleSheetProps {
  raffle: ShopRaffle;
  visible: boolean;
  currency: string;
  /** This shopper may buy a slot right now (the primary button buys one). */
  canBuySlot: boolean;
  onBuySlot: () => void;
  onClose: () => void;
}

const DAY_MS = 86_400_000;

function dateText(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "";
}

/** "52 days left", "Last day to join", or "" once it's over. */
function timeLeftText(endsAt: string, now: number): string {
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end) || end <= now) return "";
  const days = Math.ceil((end - now) / DAY_MS);
  return days <= 1 ? "Last day to join" : `${days} days left`;
}

/** The raffle's details: prizes, slots left, how to join, rules, mechanics, and a way in. */
export function RaffleSheet({ raffle, visible, currency, canBuySlot, onBuySlot, onClose }: RaffleSheetProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  /** The photo open full screen, or null. */
  const [viewing, setViewing] = useState<number | null>(null);
  /** When the sheet mounted: enough precision for a "days left" line. */
  const [openedAt] = useState(() => Date.now());
  const photos = useMemo(() => rafflePhotos(raffle), [raffle]);
  const namesLine = prizeNamesLine(raffle, photos.length > 0);
  const fmt = (n: number) => money(n, currency);
  const steps = howToJoin(raffle, fmt);
  const rules = raffleRulesFor(raffle);
  const starts = dateText(raffle.startsAt);
  const ends = dateText(raffle.endsAt);
  const timeLeft = timeLeftText(raffle.endsAt, openedAt);
  const availability = slotAvailability(raffle);
  const soldOut = availability?.left === 0;

  const close = () => {
    setViewing(null);
    onClose();
  };
  // Android back closes the photo viewer before the sheet.
  const back = () => (viewing !== null ? setViewing(null) : close());

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={back} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.root}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close raffle details" onPress={close} style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.overlay }]} />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: t.colors.bg, paddingBottom: insets.bottom + SPACE.lg }]}
        >
          <View style={[styles.grip, { backgroundColor: t.colors.border }]} />
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={close} style={styles.close}>
            <Ionicons name="close" size={22} color={t.colors.textMuted} />
          </Pressable>
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <View style={{ gap: SPACE.xs }}>
              <AppText variant="overline" color={RAFFLE_GOLD}>Raffle promo</AppText>
              <AppText variant="title" brandFont accessibilityRole="header">{raffle.title}</AppText>
              {namesLine ? <AppText variant="label" color="muted">{namesLine}</AppText> : null}
            </View>

            {starts && ends ? (
              <View style={{ gap: SPACE.xs }}>
                <View style={[styles.dates, { borderColor: RAFFLE_GOLD, backgroundColor: RAFFLE_GOLD }]}>
                  <View style={[styles.dateCell, { backgroundColor: t.colors.surface }]}>
                    <AppText variant="overline" color="muted">Starts</AppText>
                    <AppText variant="label" style={styles.bold}>{starts}</AppText>
                  </View>
                  <View style={[styles.dateCell, { backgroundColor: t.colors.surface }]}>
                    <AppText variant="overline" color="muted">Ends</AppText>
                    <AppText variant="label" style={styles.bold}>{ends}</AppText>
                  </View>
                </View>
                {timeLeft ? <AppText variant="label" color="muted">⏳ {timeLeft}</AppText> : null}
              </View>
            ) : null}

            {photos.length > 0 ? (
              <PrizeCarousel photos={photos} width={width - SPACE.xl * 2} onOpen={setViewing} />
            ) : null}

            {availability ? <SlotsMeter availability={availability} /> : null}

            {steps.length > 0 ? (
              <View style={{ gap: SPACE.sm }}>
                <AppText variant="heading" accessibilityRole="header">How to join</AppText>
                <View accessibilityRole="list" style={{ gap: SPACE.sm }}>
                  {steps.map((s, i) => (
                    <View key={s} style={styles.step}>
                      <View style={[styles.stepNo, { backgroundColor: RAFFLE_GOLD }]}>
                        <AppText variant="caption" color={RAFFLE_GOLD_INK} style={styles.bold}>{String(i + 1)}</AppText>
                      </View>
                      <AppText variant="body" style={{ flex: 1 }}>{s}</AppText>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={{ gap: SPACE.sm }}>
              <AppText variant="heading" accessibilityRole="header">Raffle rules</AppText>
              <RulesList rules={rules} />
            </View>

            {raffle.mechanics ? (
              <View style={{ gap: SPACE.xs }}>
                <AppText variant="heading" accessibilityRole="header">Mechanics</AppText>
                <AppText variant="body" color="muted" selectable>{raffle.mechanics}</AppText>
              </View>
            ) : null}

            {soldOut ? (
              <Button variant="secondary" icon="ticket-outline" label="All slots taken" disabled onPress={() => undefined} />
            ) : canBuySlot ? (
              <Button icon="ticket-outline" label={`Buy a slot · ${fmt(raffle.slotPrice)}`} onPress={onBuySlot} accessibilityHint="Adds a raffle slot to your cart" />
            ) : (
              <Button icon="storefront-outline" label="Start shopping" onPress={close} />
            )}

            {raffle.permitNo ? (
              <AppText variant="caption" color="faint" style={styles.center}>{`Per DTI Fair Trade Permit No. ${raffle.permitNo}`}</AppText>
            ) : null}
          </ScrollView>
        </View>
        {viewing !== null ? <PrizeViewer photos={photos} startIndex={viewing} onClose={() => setViewing(null)} /> : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  sheet: { maxHeight: "88%", borderTopLeftRadius: RADIUS.lg * 2, borderTopRightRadius: RADIUS.lg * 2, paddingTop: SPACE.sm },
  grip: { alignSelf: "center", width: 40, height: 4, borderRadius: RADIUS.pill },
  close: { position: "absolute", top: SPACE.xs, right: SPACE.xs, width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", zIndex: 1 },
  body: { paddingHorizontal: SPACE.xl, paddingTop: SPACE.lg, gap: SPACE.xl },
  step: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.md },
  stepNo: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", marginTop: 1 },
  bold: { fontWeight: "700" },
  dates: { flexDirection: "row", gap: 1, borderWidth: 1, borderRadius: RADIUS.md, overflow: "hidden" },
  dateCell: { flex: 1, paddingVertical: SPACE.sm, paddingHorizontal: SPACE.md, gap: 2 },
  center: { textAlign: "center" },
});
