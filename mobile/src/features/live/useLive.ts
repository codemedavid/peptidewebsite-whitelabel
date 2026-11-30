import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { liveApi, qk } from "@/api/endpoints";
import { ApiError } from "@/api/client";
import { useSignedIn } from "@/auth/SessionProvider";

/**
 * The live snapshot, refreshed every `intervalMs` — but only while the screen
 * using it is focused and the app is in front, so a backgrounded phone never
 * polls. Home and the Live screen share one cache entry.
 */
export function useLive(intervalMs: number) {
  const { me, scope } = useSignedIn();
  const [focused, setFocused] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAppActive(s === "active"));
    return () => sub.remove();
  }, []);

  return useQuery({
    queryKey: qk.live(scope),
    queryFn: liveApi.get,
    // Older servers send no liveView flag: they gated Live on analytics.
    // Owners without it still ask: the server answers with a sneak peek
    // (real totals, no people) when Live view is offered to the store.
    enabled: (me.can.liveView ?? me.can.analytics) || me.actor.kind === "owner",
    retry: false,
    // A 403 means "not for this store": stop asking. Anything else (slow
    // server, network blip) keeps polling, just three times slower.
    refetchInterval: (query) => {
      if (!focused || !appActive) return false;
      const err = query.state.error;
      if (err instanceof ApiError && err.status === 403) return false;
      return query.state.status === "error" ? intervalMs * 3 : intervalMs;
    },
    placeholderData: (prev) => prev,
  });
}
