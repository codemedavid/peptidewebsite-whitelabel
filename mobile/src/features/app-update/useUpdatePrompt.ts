/**
 * "PepWorld has a new update": when the store has a newer release than the
 * one installed, say so and offer the store page.
 *
 * The newest version comes from the server (GET /app-version), which reads
 * the live App Store listing, so this fires on its own on every release, as
 * soon as the update can actually be downloaded. Checked on launch and when
 * the app comes back to the foreground (at most every few hours). "Later"
 * snoozes THAT version for a day; a newer release asks again right away.
 */
import { useEffect } from "react";
import { Alert, AppState, Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { api } from "@/api/client";
import type { AppVersionResponse } from "@contract";

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const SNOOZE_MS = 24 * 60 * 60 * 1000;
const SNOOZE_KEY = "pepweb.updateSnooze.v1";

/** a > b, comparing dotted numbers ("1.0.10" > "1.0.9"). */
export function isNewerVersion(a: string, b: string): boolean {
  const pa = a.split(".").map((n) => Number(n) || 0);
  const pb = b.split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

async function snoozed(version: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    const s = raw ? (JSON.parse(raw) as { version?: string; until?: number }) : null;
    return s?.version === version && (s.until ?? 0) > Date.now();
  } catch {
    return false;
  }
}

async function snooze(version: string): Promise<void> {
  await AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify({ version, until: Date.now() + SNOOZE_MS })).catch(() => undefined);
}

async function checkForUpdate(): Promise<void> {
  const installed = Constants.expoConfig?.version;
  if (!installed || (Platform.OS !== "ios" && Platform.OS !== "android")) return;
  let res: AppVersionResponse;
  try {
    res = await api<AppVersionResponse>("/app-version", { auth: false });
  } catch {
    return; // offline or server hiccup: ask again next time
  }
  const target = Platform.OS === "ios" ? res.ios : res.android;
  if (!target.latest || !isNewerVersion(target.latest, installed) || (await snoozed(target.latest))) return;
  const latest = target.latest;
  Alert.alert(
    "PepWorld has a new update",
    "Update yours now to get the newest features and fixes.",
    [
      { text: "Later", style: "cancel", onPress: () => void snooze(latest) },
      { text: "Update now", onPress: () => void Linking.openURL(target.url).catch(() => undefined) },
    ],
    { cancelable: true, onDismiss: () => void snooze(latest) },
  );
}

/** Mount once near the app root (it runs for signed-in and signed-out users). */
export function useUpdatePrompt(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    const run = () => {
      if (Date.now() - last < CHECK_EVERY_MS) return;
      last = Date.now();
      void checkForUpdate();
    };
    run();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") run();
    });
    return () => sub.remove();
  }, [enabled]);
}
