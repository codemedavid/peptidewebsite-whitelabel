import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Pressable, RefreshControl, ScrollView, Share, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import { useQuery } from "@tanstack/react-query";
import { qk, referralsApi } from "@/api/endpoints";
import { useSignedIn } from "@/auth/SessionProvider";
import { ChatButton } from "@/features/community/components/ChatKit";
import { ChatText } from "@/features/community/components/ChatText";
import { NavBar } from "@/features/community/components/Headers";
import { CHAT, GUTTER, INTER, RADII, SHADOWS, useChatBrand } from "@/features/community/theme";

const COPIED_MS = 1800;

/**
 * Customer → Me → Refer friends. The customer's own referral code, a share
 * sheet with the invite link, and the rewards they've earned (store credit and
 * vouchers, spent through the checkout's discount code). Same server core as
 * the website's My Account card (lib/storefront/referrals.server.ts).
 */
export default function ReferralsScreen() {
  const b = useChatBrand();
  const { scope } = useSignedIn();
  const q = useQuery({ queryKey: qk.referrals(scope), queryFn: referralsApi.mine });
  const [copied, setCopied] = useState<string | null>(null);
  const data = q.data;
  const money = (n: number) => `${data?.currency ?? "₱"}${n.toLocaleString()}`;

  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const copy = async (key: string, text: string) => {
    clearTimeout(copyTimer.current);
    try {
      await Clipboard.setStringAsync(text);
    } catch {
      AccessibilityInfo.announceForAccessibility("Couldn't copy");
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    AccessibilityInfo.announceForAccessibility("Copied");
    setCopied(key);
    copyTimer.current = setTimeout(() => setCopied(null), COPIED_MS);
  };

  return (
    <View style={{ flex: 1, backgroundColor: CHAT.canvas }}>
      <NavBar title="Refer friends" />
      {q.isPending ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={b.brand} />
        </View>
      ) : q.isError || !data ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: GUTTER * 2, gap: 12 }}>
          <ChatText variant="callout" style={{ textAlign: "center" }}>
            {q.error instanceof Error ? q.error.message : "Couldn't load your referral code."}
          </ChatText>
          <ChatButton label="Try again" tone="tinted" onPress={() => void q.refetch()} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: GUTTER, gap: 16, paddingBottom: 48 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={b.brand} />}
        >
          <LinearGradient colors={[b.brand, b.brandDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: RADII.lg, padding: 20, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="gift" size={20} color={b.onBrand} />
              <ChatText variant="caption" color={b.onBrand} style={{ fontFamily: INTER.bold, letterSpacing: 1 }}>
                INVITE FRIENDS
              </ChatText>
            </View>
            <ChatText variant="title" color={b.onBrand} accessibilityRole="header" style={{ fontSize: 22, lineHeight: 28 }}>
              {data.headline}
            </ChatText>
            <ChatText variant="footnote" color={b.onBrand}>
              {data.explainer}
            </ChatText>
          </LinearGradient>

          {data.live && data.code ? (
            <View style={[{ backgroundColor: CHAT.surface, borderRadius: RADII.lg, padding: 16, gap: 14 }, SHADOWS.hairline]}>
              <ChatText variant="caption">Your code</ChatText>
              <Pressable
                onPress={() => void copy("code", data.code ?? "")}
                accessibilityRole="button"
                accessibilityLabel={`Your code ${data.code}. Tap to copy.`}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderWidth: 2,
                  borderStyle: "dashed",
                  borderColor: b.brand,
                  backgroundColor: b.brandSoft,
                  borderRadius: RADII.md,
                  paddingVertical: 14,
                  paddingHorizontal: 16,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <ChatText style={{ fontFamily: INTER.bold, fontSize: 24, lineHeight: 30, letterSpacing: 2 }}>{data.code}</ChatText>
                <ChatText variant="footnote" color={b.brandText} style={{ fontFamily: INTER.bold }}>
                  {copied === "code" ? "Copied" : "Copy"}
                </ChatText>
              </Pressable>
              <ChatButton
                label="Share invite link"
                icon="share-outline"
                // The message already ends with the link; passing `url` as well
                // makes iOS targets like Messages show it twice.
                onPress={() => void Share.share({ message: data.shareMessage }).catch(() => undefined)}
              />
              <ChatButton
                label={copied === "link" ? "Message copied" : "Copy invite message"}
                tone="tinted"
                icon="copy-outline"
                onPress={() => void copy("link", data.shareMessage)}
              />
            </View>
          ) : (
            <ChatText variant="callout" style={{ textAlign: "center" }}>
              Referrals are paused right now. Your rewards below still work.
            </ChatText>
          )}

          <View style={[{ flexDirection: "row", backgroundColor: CHAT.surface, borderRadius: RADII.lg, paddingVertical: 12 }, SHADOWS.hairline]}>
            {[
              { value: String(data.friendsJoined), label: "Friends ordered" },
              { value: String(data.rewardsEarned), label: "Rewards earned" },
              { value: money(data.creditBalance), label: "Store credit" },
            ].map((s, i) => (
              <View key={s.label} style={{ flex: 1, alignItems: "center", gap: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: CHAT.hairline }}>
                <ChatText style={{ fontFamily: INTER.bold, fontSize: 18, lineHeight: 24 }}>{s.value}</ChatText>
                <ChatText variant="caption">{s.label}</ChatText>
              </View>
            ))}
          </View>
          {data.pending > 0 ? (
            <ChatText variant="footnote" style={{ textAlign: "center" }}>
              {data.pending === 1 ? "1 reward is" : `${data.pending} rewards are`} waiting for the store to confirm the order.
            </ChatText>
          ) : null}

          {data.creditBalance > 0 || data.vouchers.length > 0 ? (
            <View style={[{ backgroundColor: CHAT.surface, borderRadius: RADII.lg, padding: 16, gap: 12 }, SHADOWS.hairline]}>
              <ChatText variant="headline" accessibilityRole="header">Your rewards</ChatText>
              {data.creditBalance > 0 ? (
                <RewardRow
                  title={`${money(data.creditBalance)} store credit`}
                  detail={`Type ${data.creditCode} in the discount code at checkout`}
                  action={copied === "credit" ? "Copied" : "Copy code"}
                  actionLabel={`Copy the code ${data.creditCode}`}
                  onPress={() => void copy("credit", data.creditCode)}
                />
              ) : null}
              {data.vouchers.map((v) => (
                <RewardRow
                  key={v.id}
                  title={`${money(v.amount)} voucher`}
                  detail={v.code}
                  action={copied === v.id ? "Copied" : "Copy code"}
                  actionLabel={`Copy voucher code ${v.code}`}
                  onPress={() => void copy(v.id, v.code)}
                />
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

interface RewardRowProps {
  title: string;
  detail: string;
  action: string;
  /** What a screen reader says for the action ("Copy voucher code RW-…"). */
  actionLabel: string;
  onPress: () => void;
}

function RewardRow({ title, detail, action, actionLabel, onPress }: RewardRowProps) {
  const b = useChatBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: b.brandSoft, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name="ticket" size={18} color={b.brandText} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <ChatText style={{ fontFamily: INTER.bold }}>{title}</ChatText>
        <ChatText variant="caption">{detail}</ChatText>
      </View>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={actionLabel} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minHeight: 44, justifyContent: "center" })}>
        <ChatText variant="footnote" color={b.brandText} style={{ fontFamily: INTER.bold }}>
          {action}
        </ChatText>
      </Pressable>
    </View>
  );
}
