import { memo, useEffect, useRef, useState } from "react";
import { Animated } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useReducedMotion } from "../hooks/useMotion";
import { tickLabel, type TickState } from "../lib/receipts";

type TicksProps = {
  state: TickState;
  /** Clock, one tick and delivered ticks. */
  color: string;
  /** Seen ticks: the WhatsApp-style blue that reads on this background. */
  seenColor: string;
  size?: number;
};

/**
 * WhatsApp-style message status: clock (sending), one tick (sent), two muted
 * ticks (delivered), two coloured ticks (seen). Turning "seen" gives the ticks
 * a small pop so the change is noticed, skipped when the OS asks for less motion.
 */
function TicksImpl({ state, color, seenColor, size = 15 }: TicksProps) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const previous = useRef(state);

  useEffect(() => {
    const was = previous.current;
    previous.current = state;
    if (reduced || state !== "read" || was === "read") return;
    scale.setValue(0.6);
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [state, reduced, scale]);

  const name = state === "pending" ? "time-outline" : state === "sent" ? "checkmark" : "checkmark-done";
  const tint = state === "read" ? seenColor : color;
  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel={tickLabel(state)}
      style={{ transform: [{ scale }], opacity: state === "delivered" ? 0.75 : 1 }}
    >
      <Ionicons name={name} size={size} color={tint} />
    </Animated.View>
  );
}

export const Ticks = memo(TicksImpl);
