import { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ShopRaffle } from "@shop-contract";
import { useReducedMotion } from "@/features/community/hooks/useMotion";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { AppText } from "@/ui/primitives";
import { useLiveRaffle } from "../../hooks";
import { RAFFLE_GOLD, RAFFLE_GOLD_INK, chanceToWinText, maxSlotsFor, slotsAllowed } from "../../lib/raffle";
import { useShop } from "../../ShopProvider";
import { PrizeCircle } from "./PrizeCircle";
import { RaffleSheet } from "./RaffleSheet";

const SIZE = 64;
const LABEL_WIDTH = 112;
const BOB_PX = 4;
const BOB_MS = 1400;

/** Raffles the shopper closed this app session (not saved: back next launch). */
const dismissedThisSession = new Set<string>();

interface RaffleBubbleProps {
  raffle: ShopRaffle | null | undefined;
  currency: string;
}

/**
 * The Shopee-style prize bubble on the shop's front page: a round prize photo
 * floating bottom-left with "Chance to win HIFU" under it. Tap = the raffle
 * sheet; × = hidden for this app session. Shoppers only (never the store
 * team's preview), only while the raffle is live and the owner shows it.
 */
export function RaffleBubble({ raffle, currency }: RaffleBubbleProps) {
  const shop = useShop();
  const live = useLiveRaffle(raffle);
  const [, setHidden] = useState(0);
  const [open, setOpen] = useState(false);

  if (!live || !live.showBubble || shop.mode === "preview" || shop.mode === "off") return null;
  if (dismissedThisSession.has(live.id)) return null;

  const hasProducts = shop.lines.length > 0;
  const canBuySlot = slotsAllowed(live, hasProducts);

  function dismiss() {
    if (!live) return;
    dismissedThisSession.add(live.id);
    setHidden((n) => n + 1);
  }

  function buySlot() {
    if (!live) return;
    // At least one, never past the slots still open.
    shop.setRaffleSlots(Math.max(1, Math.min(shop.raffleSlots, maxSlotsFor(live))));
    setOpen(false);
    router.push(shop.paths.cart);
  }

  return (
    <>
      <FloatingPrize raffle={live} bottomInset={shop.mode === "guest"} onOpen={() => setOpen(true)} onDismiss={dismiss} />
      <RaffleSheet
        raffle={live}
        visible={open}
        currency={currency}
        canBuySlot={canBuySlot}
        onBuySlot={buySlot}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

interface FloatingPrizeProps {
  raffle: ShopRaffle;
  /** No tab bar below (the guest shop): clear the home indicator ourselves. */
  bottomInset: boolean;
  onOpen: () => void;
  onDismiss: () => void;
}

function FloatingPrize({ raffle, bottomInset, onOpen, onDismiss }: FloatingPrizeProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const bob = useBob();
  const label = chanceToWinText(raffle);
  const prize = raffle.prizes[0];

  return (
    <View pointerEvents="box-none" style={[styles.anchor, { bottom: SPACE.lg + (bottomInset ? insets.bottom : 0) }]}>
      <Animated.View style={[styles.float, { transform: [{ translateY: bob }] }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}. ${raffle.title}`}
          accessibilityHint="Opens the raffle details"
          onPress={() => {
            void Haptics.selectionAsync().catch(() => undefined);
            onOpen();
          }}
          style={({ pressed }) => [styles.tap, pressed ? styles.pressed : null]}
        >
          <View style={[styles.photo, { shadowColor: "#000" }]}>
            <PrizeCircle image={prize?.image} size={SIZE} />
          </View>
          <View style={[styles.pill, { backgroundColor: RAFFLE_GOLD, borderColor: t.colors.surface }]}>
            <AppText variant="caption" color={RAFFLE_GOLD_INK} numberOfLines={2} style={styles.pillText}>{label}</AppText>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide raffle promo"
          hitSlop={12}
          onPress={onDismiss}
          style={[styles.close, { backgroundColor: t.colors.text, borderColor: t.colors.surface }]}
        >
          <Ionicons name="close" size={12} color={t.colors.surface} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** A gentle up-and-down float; still when the OS asks for less motion. */
function useBob(): Animated.Value {
  const reduced = useReducedMotion();
  const [y] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      y.setValue(0);
      return;
    }
    const ease = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: -BOB_PX, duration: BOB_MS, easing: ease, useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: BOB_MS, easing: ease, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, y]);
  return y;
}

const styles = StyleSheet.create({
  anchor: { position: "absolute", left: SPACE.lg, width: LABEL_WIDTH, alignItems: "center" },
  float: { width: LABEL_WIDTH, alignItems: "center" },
  tap: { alignItems: "center" },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  photo: {
    borderRadius: SIZE / 2,
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  pill: {
    marginTop: -SPACE.sm,
    maxWidth: LABEL_WIDTH,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
  },
  pillText: { fontWeight: "700", fontSize: 11, lineHeight: 14, textAlign: "center" },
  close: {
    position: "absolute",
    top: -4,
    right: (LABEL_WIDTH - SIZE) / 2 - 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
