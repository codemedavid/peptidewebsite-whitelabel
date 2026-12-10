import { useEffect } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSignedIn } from "@/auth/SessionProvider";
import { usePromoOptIn } from "@/features/promo/PromoOptIn";
import { markPromoInviteAsked } from "@/features/promo/promo-invite";
import { useTheme } from "@/theme/ThemeProvider";
import { SPACE } from "@/theme/tokens";
import { AppText, Button, Card, type IconName } from "@/ui/primitives";

type PerkProps = { icon: IconName; title: string; body: string };

function Perk({ icon, title, body }: PerkProps) {
  const t = useTheme();
  return (
    <View style={styles.perk}>
      <View style={[styles.perkIcon, { backgroundColor: t.tone("info").bg }]}>
        <Ionicons name={icon} size={20} color={t.tone("info").fg} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption" color="muted">{body}</AppText>
      </View>
    </View>
  );
}

/**
 * The one-time "Promos & events" invite (features/promo/promo-invite.ts):
 * the explicit yes App Store 4.5.4 requires for promo pushes, asked in one
 * screen instead of a switch buried under Me. Marked asked on open, so
 * "Not now" (or swiping it away) is final; Me → Promos & events stays.
 */
export default function PromoInvite() {
  const t = useTheme();
  const { me, scope } = useSignedIn();
  const promo = usePromoOptIn();
  const store = me.store.name;

  useEffect(() => {
    void markPromoInviteAsked(scope);
  }, [scope]);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));

  async function turnOn() {
    await promo.set(true);
    close();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={[styles.hero, { backgroundColor: t.brand.primary }]}>
          <Ionicons name="megaphone" size={28} color={t.brand.onPrimary} />
        </View>
        <AppText variant="title" brandFont accessibilityRole="header">
          {`Don't miss ${store}'s promos`}
        </AppText>
        <AppText variant="body" color="muted">
          {"Turn on Promos & events and we'll send you a notification when something good is on."}
        </AppText>

        <Card style={{ gap: SPACE.lg }}>
          <Perk icon="pricetags-outline" title="Sales and promo codes" body="Be first to know when prices drop." />
          <Perk icon="sparkles-outline" title="New drops and group buys" body="Get in before the slots fill up." />
          <Perk icon="calendar-outline" title="Events" body="Live sales and store announcements." />
        </Card>

        <AppText variant="caption" color="muted">
          {"Never more than 3 a day. Turn it off any time in Me → Promos & events."}
        </AppText>

        <Button label="Yes, send me promos" icon="notifications" loading={promo.isBusy} onPress={() => void turnOn()} />
        <Button label="Not now" variant="ghost" onPress={close} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { padding: SPACE.xl, gap: SPACE.lg, paddingBottom: SPACE.xxxl },
  hero: { width: 64, height: 64, borderRadius: 20, alignItems: "center", justifyContent: "center", marginTop: SPACE.lg },
  perk: { flexDirection: "row", gap: SPACE.md, alignItems: "flex-start" },
  perkIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
