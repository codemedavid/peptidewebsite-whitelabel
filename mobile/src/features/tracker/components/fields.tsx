/**
 * Form fields for tracker screens. No native picker package is bundled, so
 * time and date are built here — which suits the research anyway: times move
 * in 5-minute steps (never a minute-by-minute wheel) and default to "now".
 *
 *   NumberField  label + big decimal box + unit
 *   TextField    label + text box (notes, names)
 *   ToggleRow    label + hint + switch
 *   TimeField    one tappable card → clock-face sheet (tap / drag the dial,
 *                hour then minutes, AM/PM, quick picks like "Now")
 *   DateField    one tappable card → calendar sheet (Yesterday / Today /
 *                Tomorrow shortcuts, min / max honoured, a tap picks + closes)
 */
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, TextInput, View, type TextInputProps } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { addDays, dayKey, formatTime, formatWeekdayDay, isTimeKey, MONTH_LONG, parseDayKey, timeMinutes, WEEKDAY_LETTERS, weekStart } from "../lib/ids";
import { ClockDial, type ClockMode } from "./ClockDial";
import { hour12Of, hour24From, relativeDayLabel, roundedNowTime, TIME_STEP_MIN } from "./clock-model";
import { Chip, ChipRow, haptic, IconButton, Pill, PressButton, TText, type IconName } from "./kit";
import { BottomSheet } from "./sheets";
import { TOUCH_MIN, TRADIUS, TSPACE, useTrackerTheme } from "./theme";

export { TIME_STEP_MIN } from "./clock-model";

// ── NumberField / TextField ───────────────────────────────────────────────

type NumberFieldProps = Omit<TextInputProps, "style"> & {
  label: string;
  /** Shown after the box ("mcg", "mL"). */
  unit?: ReactNode;
  hint?: string;
  isInvalid?: boolean;
  /** The big centred style used for the dose on the log screen. */
  isLarge?: boolean;
};

export function NumberField({ label, unit, hint, isInvalid, isLarge, ...input }: NumberFieldProps) {
  const th = useTrackerTheme();
  return (
    <View style={styles.field}>
      <TText variant="meta" color="soft">
        {label}
      </TText>
      <View style={[styles.numberRow, isLarge ? styles.numberRowLarge : null, { backgroundColor: th.surface, borderColor: isInvalid ? th.status.missed.solid : th.line }]}>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          keyboardType="decimal-pad"
          inputMode="decimal"
          placeholderTextColor={th.inkFaint}
          selectionColor={th.brand}
          keyboardAppearance={th.scheme}
          maxFontSizeMultiplier={1.4}
          style={[isLarge ? th.type.hero : th.type.number, styles.numberInput, { color: th.ink }]}
          {...input}
        />
        {typeof unit === "string" ? (
          <TText variant={isLarge ? "title" : "bodyStrong"} color="soft">
            {unit}
          </TText>
        ) : (
          unit
        )}
      </View>
      {hint ? (
        <TText variant="meta" color={isInvalid ? th.status.missed.text : "faint"}>
          {hint}
        </TText>
      ) : null}
    </View>
  );
}

export function TextField({ label, hint, ...input }: Omit<TextInputProps, "style"> & { label: string; hint?: string }) {
  const th = useTrackerTheme();
  return (
    <View style={styles.field}>
      <TText variant="meta" color="soft">
        {label}
      </TText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={th.inkFaint}
        selectionColor={th.brand}
        keyboardAppearance={th.scheme}
        maxFontSizeMultiplier={1.6}
        style={[th.type.body, styles.textInput, { color: th.ink, backgroundColor: th.surface, borderColor: th.line }, input.multiline ? styles.multiline : null]}
        {...input}
      />
      {hint ? (
        <TText variant="meta" color="faint">
          {hint}
        </TText>
      ) : null}
    </View>
  );
}

// ── ToggleRow ─────────────────────────────────────────────────────────────

export function ToggleRow({ label, hint, value, onChange, isDisabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; isDisabled?: boolean }) {
  const th = useTrackerTheme();
  return (
    <View style={styles.toggle}>
      <View style={styles.fill}>
        <TText variant="bodyStrong" color={isDisabled ? "faint" : "ink"}>
          {label}
        </TText>
        {hint ? (
          <TText variant="meta" color="soft">
            {hint}
          </TText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={(v) => {
          haptic("select");
          onChange(v);
        }}
        disabled={isDisabled}
        accessibilityLabel={label}
        accessibilityHint={hint}
        trackColor={{ false: th.line, true: th.brand }}
        thumbColor={th.surface}
        ios_backgroundColor={th.line}
      />
    </View>
  );
}

// ── Picker card (the closed state of TimeField / DateField) ───────────────

type PickerCardProps = {
  icon: IconName;
  label: string;
  value: string;
  /** Read aloud instead of `value` ("Thursday, October 28"). */
  spokenValue?: string;
  hint: string;
  badge?: string | null;
  isValueNumeric?: boolean;
  onPress: () => void;
};

function PickerCard({ icon, label, value, spokenValue, hint, badge, isValueNumeric, onPress }: PickerCardProps) {
  const th = useTrackerTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${spokenValue ?? value}`}
      accessibilityHint={hint}
      onPress={() => {
        haptic("tap");
        onPress();
      }}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? th.surfaceAlt : th.surface, borderColor: th.line }]}
    >
      <View style={[styles.cardIcon, { backgroundColor: th.brandTint }]}>
        <Ionicons name={icon} size={20} color={th.brand} />
      </View>
      <View style={styles.fill}>
        <TText variant="micro" color="faint" numberOfLines={1}>
          {label}
        </TText>
        <View style={styles.cardValueRow}>
          <TText variant={isValueNumeric ? "number" : "headline"} tabular={isValueNumeric} numberOfLines={1}>
            {value}
          </TText>
          {badge ? <Pill label={badge} tone="brand" /> : null}
        </View>
      </View>
      <TText variant="meta" color="brand">
        Change
      </TText>
    </Pressable>
  );
}

// ── Time ──────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

/** One-tap answers for the usual dose times; "Now" is added when the sheet opens. */
const QUICK_TIMES: { time: string; label: string; icon: IconName }[] = [
  { time: "08:00", label: "8:00 AM", icon: "sunny-outline" },
  { time: "12:00", label: "Noon", icon: "partly-sunny-outline" },
  { time: "18:00", label: "6:00 PM", icon: "cloudy-night-outline" },
  { time: "21:00", label: "9:00 PM", icon: "moon-outline" },
];

type TimeFieldProps = {
  /** "HH:MM" */
  value: string;
  onChange: (time: string) => void;
  label: string;
};

export function TimeField({ value, onChange, label }: TimeFieldProps) {
  const [opened, setOpened] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const safe = isTimeKey(value) ? value : "09:00";
  return (
    <>
      <PickerCard
        icon="time-outline"
        label={label}
        value={formatTime(safe)}
        hint="Opens a clock to pick the time"
        isValueNumeric
        onPress={() => {
          setOpened((n) => n + 1);
          setIsOpen(true);
        }}
      />
      {/* Re-keyed per open, so a cancelled change never lingers into the next open. */}
      <TimePickerSheet key={opened} visible={isOpen} value={safe} label={label} onClose={() => setIsOpen(false)} onDone={onChange} />
    </>
  );
}

type TimePickerSheetProps = { visible: boolean; value: string; label: string; onClose: () => void; onDone: (t: string) => void };

function TimePickerSheet({ visible, value, label, onClose, onDone }: TimePickerSheetProps) {
  const start = timeMinutes(value) ?? 0;
  const [hour24, setHour24] = useState(Math.floor(start / 60));
  const [minute, setMinute] = useState((Math.round((start % 60) / TIME_STEP_MIN) * TIME_STEP_MIN) % 60);
  const [mode, setMode] = useState<ClockMode>("hour");
  const [now] = useState(() => roundedNowTime(new Date()));

  const isPm = hour24 >= 12;
  const hour12 = hour12Of(hour24);
  const chosen = `${pad(hour24)}:${pad(minute)}`;

  const applyTime = (time: string) => {
    const m = timeMinutes(time) ?? 0;
    haptic("select");
    setHour24(Math.floor(m / 60));
    setMinute(m % 60);
  };
  const setHalf = (pm: boolean) => {
    if (pm === isPm) return;
    haptic("select");
    setHour24(hour24From(hour12, pm));
  };
  const quick = [{ time: now, label: "Now", icon: "flash-outline" as IconName }, ...QUICK_TIMES];
  const prompt = mode === "hour" ? "Tap or drag around the clock to pick the hour" : "Now pick the minutes";

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={label}
      footer={
        <PressButton
          label={`Set ${formatTime(chosen)}`}
          icon="checkmark-circle"
          onPress={() => {
            onDone(chosen);
            onClose();
          }}
        />
      }
    >
      <View style={styles.readout}>
        <ReadoutPart text={String(hour12)} spoken={`Hour, ${hour12}`} isActive={mode === "hour"} onPress={() => setMode("hour")} />
        <TText variant="hero" color="faint" style={styles.readoutColon}>
          :
        </TText>
        <ReadoutPart text={pad(minute)} spoken={`Minutes, ${minute}`} isActive={mode === "minute"} onPress={() => setMode("minute")} />
        <View style={styles.halfColumn} accessibilityRole="radiogroup" accessibilityLabel="Morning or afternoon">
          <HalfButton label="AM" isSelected={!isPm} onPress={() => setHalf(false)} />
          <HalfButton label="PM" isSelected={isPm} onPress={() => setHalf(true)} />
        </View>
      </View>
      <TText variant="meta" color="soft" style={styles.center} accessibilityLiveRegion="polite">
        {prompt}
      </TText>
      <ClockDial
        mode={mode}
        hour12={hour12}
        minute={minute}
        onPick={(m, v) => (m === "hour" ? setHour24(hour24From(v, isPm)) : setMinute(v))}
        onRelease={(m) => {
          if (m === "hour") setMode("minute");
        }}
      />
      <ChipRow label="Quick picks">
        {quick.map((q) => (
          <Chip key={q.label} label={q.label} icon={q.icon} isSelected={q.time === chosen} onPress={() => applyTime(q.time)} />
        ))}
      </ChipRow>
    </BottomSheet>
  );
}

function ReadoutPart({ text, spoken, isActive, onPress }: { text: string; spoken: string; isActive: boolean; onPress: () => void }) {
  const th = useTrackerTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ selected: isActive }}
      accessibilityHint={isActive ? undefined : "Switches the clock to this"}
      onPress={() => {
        haptic("select");
        onPress();
      }}
      style={[styles.readoutPart, { backgroundColor: isActive ? th.brandSoft : th.surfaceAlt }]}
    >
      <TText variant="hero" tabular color={isActive ? th.brandText : th.ink}>
        {text}
      </TText>
    </Pressable>
  );
}

function HalfButton({ label, isSelected, onPress }: { label: string; isSelected: boolean; onPress: () => void }) {
  const th = useTrackerTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: isSelected }}
      onPress={onPress}
      style={[styles.halfButton, { backgroundColor: isSelected ? th.brandSoft : "transparent", borderColor: isSelected ? th.brand : th.line }]}
    >
      <TText variant="bodyStrong" color={isSelected ? th.brandText : th.inkSoft}>
        {label}
      </TText>
    </Pressable>
  );
}

// ── Date ──────────────────────────────────────────────────────────────────

type DateFieldProps = {
  /** "YYYY-MM-DD" */
  value: string;
  onChange: (day: string) => void;
  label: string;
  min?: string;
  max?: string;
};

const SPOKEN_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function spokenDay(day: string): string {
  const d = parseDayKey(day);
  return `${SPOKEN_WEEKDAY[d.getDay()]}, ${MONTH_LONG[d.getMonth()]} ${d.getDate()}`;
}

export function DateField({ value, onChange, label, min, max }: DateFieldProps) {
  const [opened, setOpened] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const badge = relativeDayLabel(value, dayKey(new Date()));
  return (
    <>
      <PickerCard
        icon="calendar-outline"
        label={label}
        value={formatWeekdayDay(value)}
        spokenValue={badge ? `${badge}, ${spokenDay(value)}` : spokenDay(value)}
        hint="Opens a calendar"
        badge={badge}
        onPress={() => {
          setOpened((n) => n + 1);
          setIsOpen(true);
        }}
      />
      <DatePickerSheet key={opened} visible={isOpen} value={value} label={label} min={min} max={max} onClose={() => setIsOpen(false)} onPick={onChange} />
    </>
  );
}

function monthKeyOf(day: string): string {
  return day.slice(0, 7);
}

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

type DatePickerSheetProps = Omit<DateFieldProps, "onChange"> & { visible: boolean; onClose: () => void; onPick: (d: string) => void };

function DatePickerSheet({ visible, value, label, min, max, onClose, onPick }: DatePickerSheetProps) {
  const [month, setMonth] = useState(monthKeyOf(value));
  const today = dayKey(new Date());
  const isOut = (d: string) => (!!min && d < min) || (!!max && d > max);
  const choose = (d: string) => {
    haptic("select");
    onPick(d);
    onClose();
  };

  const first = `${month}-01`;
  const days = Array.from({ length: 42 }, (_, i) => addDays(weekStart(first), i));
  // Drop a trailing week that holds no day of this month (5-week months).
  const visibleDays = monthKeyOf(days[35]) === month ? days : days.slice(0, 35);
  const [y, m] = month.split("-").map(Number);
  const canPrev = !min || shiftMonth(month, -1) >= monthKeyOf(min);
  const canNext = !max || shiftMonth(month, 1) <= monthKeyOf(max);
  const shortcuts = [addDays(today, -1), today, addDays(today, 1)].filter((d) => !isOut(d));

  return (
    <BottomSheet visible={visible} onClose={onClose} title={label} subtitle={`Selected: ${formatWeekdayDay(value)}`}>
      {shortcuts.length > 0 ? (
        <ChipRow label="Shortcuts">
          {shortcuts.map((d) => (
            <Chip key={d} label={relativeDayLabel(d, today) ?? formatWeekdayDay(d)} isSelected={d === value} onPress={() => choose(d)} />
          ))}
        </ChipRow>
      ) : null}
      <View style={styles.monthHead}>
        <IconButton icon="chevron-back" label="Previous month" isDisabled={!canPrev} onPress={() => setMonth(shiftMonth(month, -1))} />
        <TText variant="headline" style={styles.monthTitle} accessibilityRole="header">
          {`${MONTH_LONG[m - 1]} ${y}`}
        </TText>
        <IconButton icon="chevron-forward" label="Next month" isDisabled={!canNext} onPress={() => setMonth(shiftMonth(month, 1))} />
      </View>
      <View>
        <View style={styles.weekRow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {WEEKDAY_LETTERS.map((l, i) => (
            <TText key={i} variant="micro" color="faint" style={styles.weekLetter}>
              {l}
            </TText>
          ))}
        </View>
        <View style={styles.monthGrid}>
          {visibleDays.map((d) => (
            <View key={d} style={styles.monthCell}>
              {monthKeyOf(d) === month ? (
                <DayCell label={String(parseDayKey(d).getDate())} spoken={spokenDay(d)} isSelected={d === value} isToday={d === today} isDisabled={isOut(d)} onPress={() => choose(d)} />
              ) : null}
            </View>
          ))}
        </View>
      </View>
    </BottomSheet>
  );
}

type DayCellProps = { label: string; spoken: string; isSelected: boolean; isToday: boolean; isDisabled: boolean; onPress: () => void };

function DayCell({ label, spoken, isSelected, isToday, isDisabled, onPress }: DayCellProps) {
  const th = useTrackerTheme();
  const textColor = isSelected ? th.onBrand : isToday ? th.brandText : th.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={isToday ? `Today, ${spoken}` : spoken}
      accessibilityState={{ selected: isSelected, disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.dayCell,
        {
          backgroundColor: isSelected ? th.brand : pressed ? th.surfaceAlt : "transparent",
          borderColor: isToday && !isSelected ? th.brand : "transparent",
          opacity: isDisabled ? 0.3 : 1,
        },
      ]}
    >
      <TText variant={isSelected || isToday ? "bodyStrong" : "body"} tabular color={textColor}>
        {label}
      </TText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: "center" },
  field: { gap: 6 },
  numberRow: { flexDirection: "row", alignItems: "center", gap: TSPACE.sm, minHeight: 52, borderWidth: 1, borderRadius: TRADIUS.md, paddingHorizontal: TSPACE.md },
  numberRowLarge: { minHeight: 76, paddingHorizontal: TSPACE.lg },
  numberInput: { flex: 1, minWidth: 0, paddingVertical: TSPACE.sm, minHeight: TOUCH_MIN },
  textInput: { minHeight: 48, borderWidth: 1, borderRadius: TRADIUS.md, paddingHorizontal: TSPACE.md, paddingVertical: TSPACE.sm },
  multiline: { minHeight: 88, textAlignVertical: "top" },
  toggle: { flexDirection: "row", alignItems: "center", gap: TSPACE.md, minHeight: 56 },
  card: { flexDirection: "row", alignItems: "center", gap: TSPACE.md, minHeight: 64, borderWidth: 1, borderRadius: TRADIUS.md, paddingHorizontal: TSPACE.md, paddingVertical: TSPACE.sm },
  cardIcon: { width: 40, height: 40, borderRadius: TRADIUS.sm, alignItems: "center", justifyContent: "center" },
  cardValueRow: { flexDirection: "row", alignItems: "center", gap: TSPACE.sm, flexWrap: "wrap" },
  readout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: TSPACE.xs },
  readoutPart: { minWidth: 88, minHeight: TOUCH_MIN * 2 + 6, borderRadius: TRADIUS.md, alignItems: "center", justifyContent: "center", paddingHorizontal: TSPACE.md },
  readoutColon: { marginHorizontal: 2 },
  halfColumn: { marginLeft: TSPACE.sm, gap: 6 },
  halfButton: { minWidth: 56, minHeight: TOUCH_MIN, borderRadius: TRADIUS.sm, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  monthHead: { flexDirection: "row", alignItems: "center", gap: TSPACE.sm },
  monthTitle: { flex: 1, textAlign: "center" },
  weekRow: { flexDirection: "row", marginBottom: TSPACE.xs },
  weekLetter: { flex: 1, textAlign: "center" },
  monthGrid: { flexDirection: "row", flexWrap: "wrap" },
  monthCell: { width: `${100 / 7}%`, alignItems: "center", paddingVertical: 2 },
  // A month cell is 1/7 of the sheet (≈ 41 pt at 320 pt wide): a circle that fills it, up to 44 pt.
  dayCell: { width: "100%", maxWidth: TOUCH_MIN, aspectRatio: 1, borderRadius: TRADIUS.pill, borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
