/**
 * A clock face for picking a time: tap a number or drag around the ring.
 * "hour" mode shows 12, 1 … 11; "minute" mode shows :00, :05 … :55.
 * The parent advances hour → minute on release (onRelease).
 *
 * Touches use the View responder props and are read from page coordinates
 * against the dial's origin captured at touch-down, so the numbers drawn on top never skew locationX. Screen readers
 * get an "adjustable" control (swipe up / down) instead of the drag.
 */
import { useRef } from "react";
import { StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import { DIAL_SLOTS, hourFromPoint, minuteFromPoint, slotPosition, TIME_STEP_MIN } from "./clock-model";
import { haptic, TText } from "./kit";
import { TSPACE, useTrackerTheme } from "./theme";

export type ClockMode = "hour" | "minute";

type ClockDialProps = {
  mode: ClockMode;
  /** 1–12 */
  hour12: number;
  /** 0–55 on the 5-minute grid */
  minute: number;
  onPick: (mode: ClockMode, value: number) => void;
  onRelease: (mode: ClockMode) => void;
};

const DIAL_MAX = 280;
const BUBBLE = 44;
const HOUR_LABELS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const pad = (n: number) => String(n).padStart(2, "0");

function valueOfSlot(mode: ClockMode, slot: number): number {
  return mode === "hour" ? HOUR_LABELS[slot] : slot * TIME_STEP_MIN;
}

function slotOfValue(mode: ClockMode, value: number): number {
  return mode === "hour" ? value % 12 : Math.round(value / TIME_STEP_MIN) % DIAL_SLOTS;
}

export function ClockDial({ mode, hour12, minute, onPick, onRelease }: ClockDialProps) {
  const th = useTrackerTheme();
  const { width, height } = useWindowDimensions();
  // Fit the sheet on small phones: never wider than the gutters, never over ~36% of the screen height.
  const size = Math.min(DIAL_MAX, width - TSPACE.gutter * 2 - TSPACE.lg, Math.round(height * 0.36));
  const centre = size / 2;
  const ring = centre - BUBBLE / 2 - 6;
  const value = mode === "hour" ? hour12 : minute;
  const selectedSlot = slotOfValue(mode, value);
  const handDeg = selectedSlot * (360 / DIAL_SLOTS);

  // Dial origin in page coordinates (set on touch-down) and the last value
  // emitted during this drag (so haptics fire once per mark, not per move).
  const origin = useRef({ x: 0, y: 0 });
  const lastEmitted = useRef<number | null>(null);

  const pickAt = (pageX: number, pageY: number) => {
    const dx = pageX - origin.current.x - centre;
    const dy = pageY - origin.current.y - centre;
    const next = mode === "hour" ? hourFromPoint(dx, dy) : minuteFromPoint(dx, dy);
    if (next === null || next === (lastEmitted.current ?? value)) return;
    lastEmitted.current = next;
    haptic("select");
    onPick(mode, next);
  };
  const onGrant = (e: GestureResponderEvent) => {
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    origin.current = { x: pageX - locationX, y: pageY - locationY };
    lastEmitted.current = null;
    pickAt(pageX, pageY);
  };

  const step = (by: 1 | -1) => {
    const slot = (selectedSlot + by + DIAL_SLOTS) % DIAL_SLOTS;
    onPick(mode, valueOfSlot(mode, slot));
  };
  const spokenValue = mode === "hour" ? `${hour12} o'clock` : `${minute} minutes`;

  return (
    <View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // Don't let the sheet's ScrollView steal a drag around the ring.
      onResponderTerminationRequest={() => false}
      onResponderGrant={onGrant}
      onResponderMove={(e) => pickAt(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      onResponderRelease={() => onRelease(mode)}
      pointerEvents="box-only"
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={mode === "hour" ? "Hour" : "Minutes"}
      accessibilityValue={{ text: spokenValue }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === "increment" ? 1 : -1)}
      style={[styles.dial, { width: size, height: size, borderRadius: centre, backgroundColor: th.surfaceAlt, borderColor: th.line }]}
    >
      {/* Hand + selection bubble: drawn pointing up, then the whole layer rotates about the centre. */}
      <View style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${handDeg}deg` }] }]}>
        <View style={[styles.hand, { left: centre - 1, top: centre - ring, height: ring, backgroundColor: th.brand }]} />
        <View style={[styles.bubble, { left: centre - BUBBLE / 2, top: centre - ring - BUBBLE / 2, backgroundColor: th.brand }]} />
      </View>
      <View style={[styles.hub, { left: centre - 5, top: centre - 5, backgroundColor: th.brand }]} />
      {HOUR_LABELS.map((h, slot) => {
        const p = slotPosition(slot, DIAL_SLOTS, ring);
        const label = mode === "hour" ? String(h) : pad(valueOfSlot("minute", slot));
        const isSelected = slot === selectedSlot;
        return (
          <View key={slot} style={[styles.label, { left: centre + p.x - BUBBLE / 2, top: centre + p.y - BUBBLE / 2 }]}>
            <TText variant={isSelected ? "headline" : "body"} tabular color={isSelected ? th.onBrand : th.ink}>
              {label}
            </TText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  dial: { alignSelf: "center", borderWidth: StyleSheet.hairlineWidth },
  hand: { position: "absolute", width: 2 },
  bubble: { position: "absolute", width: BUBBLE, height: BUBBLE, borderRadius: BUBBLE / 2 },
  hub: { position: "absolute", width: 10, height: 10, borderRadius: 5 },
  label: { position: "absolute", width: BUBBLE, height: BUBBLE, alignItems: "center", justifyContent: "center" },
});
