/**
 * The one-time "Promos & events" invite (app/(app)/promo-invite.tsx).
 *
 * Promo pushes need the customer's explicit yes (App Store 4.5.4), and the
 * only place to give it used to be a switch under Me, so few ever did. The
 * invite asks once per account on this phone, the session AFTER the
 * first-sign-in welcome (never stacked on it). "Not now" is remembered too:
 * we ask once, never nag; the Me switch stays for later.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { MeResponse } from "@contract";

const KEY = (scope: string) => `pepweb.promoInvite.v1:${scope}`;

/** Should this signed-in account be invited (before the local "asked" check)? */
export function promoInviteEligible(me: MeResponse): boolean {
  return me.mode === "customer" && me.promoPush?.enabled === true && me.promoPush.optedIn !== true;
}

export async function promoInviteAsked(scope: string): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY(scope)).catch(() => null)) === "1";
}

export async function markPromoInviteAsked(scope: string): Promise<void> {
  await AsyncStorage.setItem(KEY(scope), "1").catch(() => undefined);
}
