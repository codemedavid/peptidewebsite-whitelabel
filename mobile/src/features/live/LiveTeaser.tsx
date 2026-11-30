import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { BlurView } from "expo-blur";
import Ionicons from "@expo/vector-icons/Ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveResponse, LiveStage } from "@contract";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { AppText, Button } from "@/ui/primitives";
import { LivePulse } from "./LivePulse";
import { STAGE_META } from "./stage";

/**
 * Live view sneak peek, for owners whose store doesn't have Live view yet.
 * The pattern big products use ("Who viewed your profile", "See who likes
 * you"): the NUMBERS are real, the people are blurred. The server only ever
 * sends totals to a locked store (lockLiveResponse); the rows under the blur
 * are placeholders, never real visitors.
 */

type Locked = LiveResponse & { locked: NonNullable<LiveResponse["locked"]> };

const UNLOCK_KEY = "mobile.live_view";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const snoozeKey = (scope: string) => `live-teaser-snooze:${scope}`;

/** Placeholder rows drawn under the blur. Not real people. */
const SAMPLE_ROWS: { place: string; what: string; stage: LiveStage }[] = [
  { place: "Visitor from Quezon City", what: "Looking at a best seller", stage: "checkout" },
  { place: "Visitor from Cebu City", what: "Added 2 items to cart", stage: "cart" },
  { place: "Visitor from Davao City", what: "Reading your lab reports", stage: "product" },
];

const pesos = (cents: number) => `₱${Math.round(cents / 100).toLocaleString("en-PH")}`;

function openUnlock() {
  router.push({ pathname: "/manage/unlock", params: { key: UNLOCK_KEY } });
}

/** Headline + sub line from the REAL counts. */
function teaserCopy(d: Locked): { title: string; sub: string; isLive: boolean; isSample: boolean } {
  const checkout = d.stages.checkout;
  if (d.total > 0) {
    return {
      title: d.total === 1 ? "Someone is on your store right now" : `${d.total} people are on your store right now`,
      sub: checkout > 0 ? `${checkout} already at checkout. See who they are.` : "See where they're from and what they're looking at.",
      isLive: true,
      isSample: false,
    };
  }
  if (d.last24h > 0) {
    return {
      title: `${d.last24h} ${d.last24h === 1 ? "person" : "people"} visited your store today`,
      sub: "See who they were and what caught their eye.",
      isLive: false,
      isSample: false,
    };
  }
  return { title: "See who's browsing your store, live", sub: "Know the moment someone lands, and who's at checkout.", isLive: false, isSample: true };
}

/** Blurred visitor rows with a lock badge on top. */
function BlurredFeed({ rows }: { rows: number }) {
  const t = useTheme();
  return (
    <View style={[styles.feed, { borderColor: t.colors.border, backgroundColor: t.colors.surface }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {SAMPLE_ROWS.slice(0, rows).map((r) => {
        const meta = STAGE_META[r.stage];
        const tone = t.tone(meta.tone);
        return (
          <View key={r.place} style={styles.row}>
            <View style={[styles.avatar, { backgroundColor: t.colors.surfaceAlt }]}>
              <Ionicons name="person" size={16} color={t.colors.textMuted} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong" numberOfLines={1}>{r.place}</AppText>
              <AppText variant="caption" color="muted" numberOfLines={1}>{r.what}</AppText>
            </View>
            <View style={[styles.chip, { backgroundColor: tone.bg }]}>
              <AppText variant="caption" style={{ color: tone.fg, fontWeight: "600" }}>{meta.short}</AppText>
            </View>
          </View>
        );
      })}
      <BlurView
        intensity={Platform.OS === "web" ? 14 : 28}
        tint="light"
        blurMethod="dimezisBlurViewSdk31Plus"
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.lockWrap} pointerEvents="none">
        <View style={[styles.lockBadge, { backgroundColor: t.colors.surface, borderColor: t.colors.border }]}>
          <Ionicons name="lock-closed" size={14} color={t.colors.text} />
          <AppText variant="caption" style={{ fontWeight: "700" }}>Live view</AppText>
        </View>
      </View>
    </View>
  );
}

function UnlockButton({ d }: { d: Locked }) {
  return d.locked.pending ? (
    <Button label="Payment in review" icon="hourglass-outline" variant="secondary" disabled onPress={() => undefined} />
  ) : (
    <Button label={`See who's there · ${pesos(d.locked.priceCents)}`} icon="eye-outline" onPress={openUnlock} />
  );
}

/** Home strip: the sneak peek under the header. "Not now" snoozes it for 7 days. */
export function LiveTeaserStrip({ data, scope }: { data: Locked; scope: string }) {
  const t = useTheme();
  const [hidden, setHidden] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(snoozeKey(scope))
      .then((v) => alive && setHidden(!!v && Date.now() - Number(v) < SNOOZE_MS))
      .catch(() => alive && setHidden(false));
    return () => {
      alive = false;
    };
  }, [scope]);

  if (hidden !== false) return null;
  const copy = teaserCopy(data);
  const accent = copy.isLive ? t.brand.link : t.colors.textMuted;

  const snooze = () => {
    setHidden(true);
    void AsyncStorage.setItem(snoozeKey(scope), String(Date.now())).catch(() => undefined);
  };

  return (
    <View style={[styles.card, { borderColor: copy.isLive ? t.brand.link : t.colors.border, backgroundColor: t.colors.surface }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${copy.title}. Open Live view preview.`} onPress={() => router.push("/live")} style={{ gap: SPACE.sm }}>
        <View style={styles.head}>
          <LivePulse color={accent} active={copy.isLive} />
          <AppText variant="overline" style={{ color: accent }}>{copy.isLive ? "Live now" : copy.isSample ? "Preview" : "Today"}</AppText>
        </View>
        <AppText variant="title">{copy.title}</AppText>
        <AppText variant="caption" color="muted">{copy.sub}</AppText>
        <BlurredFeed rows={2} />
      </Pressable>
      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          <UnlockButton d={data} />
        </View>
        <Button label="Not now" variant="ghost" onPress={snooze} />
      </View>
    </View>
  );
}

const BENEFITS: { icon: "location-outline" | "pricetag-outline" | "flash-outline"; text: string }[] = [
  { icon: "location-outline", text: "Where each visitor is browsing from" },
  { icon: "pricetag-outline", text: "The exact product they're looking at" },
  { icon: "flash-outline", text: "Who's at checkout, so you can reply fast and close the sale" },
];

/** The Live screen for a locked store: real counts up top, everything else blurred. */
export function LiveTeaserPage({ data }: { data: Locked }) {
  const t = useTheme();
  const copy = teaserCopy(data);
  const stages: LiveStage[] = ["browsing", "product", "cart", "checkout"];

  return (
    <View style={{ gap: SPACE.lg }}>
      <View style={[styles.hero, { backgroundColor: copy.isLive ? t.tone("success").bg : t.colors.surface, borderColor: t.colors.border }]}>
        <View style={styles.head}>
          <LivePulse color={copy.isLive ? t.brand.link : t.colors.textMuted} active={copy.isLive} size={12} />
          <AppText variant="overline">{copy.isLive ? "Live now" : copy.isSample ? "Preview" : "Last 24 hours"}</AppText>
        </View>
        <AppText variant="title">{copy.title}</AppText>
        <AppText variant="caption" color="muted">{copy.sub}</AppText>
        <View style={styles.tiles}>
          {stages.map((s) => (
            <View key={s} style={[styles.tile, { backgroundColor: t.colors.surface, borderColor: t.colors.border }]}>
              <AppText variant="title">{String(data.stages[s])}</AppText>
              <AppText variant="caption" color="muted" numberOfLines={1}>{STAGE_META[s].short}</AppText>
            </View>
          ))}
        </View>
      </View>

      <BlurredFeed rows={3} />

      <View style={{ gap: SPACE.sm }}>
        <AppText variant="bodyStrong">Unlock Live view to see</AppText>
        {BENEFITS.map((b) => (
          <View key={b.text} style={styles.benefit}>
            <Ionicons name={b.icon} size={18} color={t.brand.link} />
            <AppText variant="body" style={{ flex: 1 }}>{b.text}</AppText>
          </View>
        ))}
        <AppText variant="caption" color="muted">One-time payment. App exclusive. Visitors stay anonymous.</AppText>
      </View>

      <UnlockButton d={data} />
    </View>
  );
}

export function isLockedLive(d: LiveResponse | undefined): d is Locked {
  return !!d?.locked;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS.lg, padding: SPACE.lg, gap: SPACE.md },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  feed: { borderWidth: 1, borderRadius: RADIUS.md, overflow: "hidden", paddingVertical: SPACE.xs },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  chip: { borderRadius: 999, paddingHorizontal: SPACE.sm, paddingVertical: 2 },
  lockWrap: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  lockBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: SPACE.md, paddingVertical: 6 },
  actions: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  hero: { borderWidth: 1, borderRadius: RADIUS.lg, padding: SPACE.lg, gap: SPACE.sm },
  tiles: { flexDirection: "row", gap: SPACE.sm, marginTop: SPACE.sm },
  tile: { flex: 1, borderWidth: 1, borderRadius: RADIUS.md, paddingVertical: SPACE.sm, alignItems: "center" },
  benefit: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
});
