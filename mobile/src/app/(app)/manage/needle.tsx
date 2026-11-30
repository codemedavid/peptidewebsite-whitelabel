import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, Stack } from "expo-router";
import type { AdminBrand } from "@/features/admin/bridge";
import { useAdminBrand, useSetupSave } from "@/features/admin/setup/data";
import { ImageField } from "@/features/admin/setup/ImageField";
import { newId } from "@/features/admin/setup/rules";
import { FormPage, Hint, Loadable, SaveBar, Section, ToggleRow, useDiscardGuard, useSavedFlash } from "@/features/admin/setup/ui";
import {
  MAX_NEEDLE_HELP,
  MAX_NEEDLE_LABEL,
  MAX_NEEDLE_MM,
  MAX_NEEDLE_OPTIONS,
  MAX_NEEDLE_QUESTION,
  MIN_NEEDLE_MM,
  mmToInchLabel,
  needleBarFractions,
  needleOptionError,
  readNeedleChoice,
  type NeedleChoice,
} from "@/features/admin/content/info-hub";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE } from "@/theme/tokens";
import { Field } from "@/ui/inputs";
import { AppText, Button, Pill } from "@/ui/primitives";

/**
 * The website's Needle Size Choice (AdminNeedleChoice → saveNeedleChoiceAction):
 * a question at checkout where the buyer picks a needle length (e.g. 8 mm vs
 * 1/2 inch), drawn to scale. The operator grants it (brand.needleChoiceEntitled);
 * the owner switches it on and edits the sizes.
 */
export default function NeedleScreen() {
  const brand = useAdminBrand();
  return (
    <>
      <Stack.Screen options={{ title: "Needle size choice" }} />
      <Loadable query={brand}>
        {/* Not granted → this screen doesn't exist for the store: the menu
            already hides it (server menu, isAdminViewVisible), and a stale
            link bounces back to More, like the website's dashboard bounce. */}
        {(b) => (b.needleChoiceEntitled === true ? <Editor brand={b} /> : <Redirect href="/more" />)}
      </Loadable>
    </>
  );
}

/** Lengths stay text while typing ("12." is a valid in-between state). */
type SizeDraft = { id: string; label: string; mm: string; note: string };
type Draft = { enabled: boolean; required: boolean; label: string; help: string; sizes: SizeDraft[]; photoUrl: string };

const draftFrom = (c: NeedleChoice): Draft => ({
  enabled: c.enabled,
  required: c.required,
  label: c.label,
  help: c.help,
  sizes: c.options.map((o) => ({ id: o.id, label: o.label, mm: String(o.lengthMm), note: o.note ?? "" })),
  photoUrl: c.photoUrl ?? "",
});

/** Exactly what the website form sends — the server normalizes it. */
const payloadOf = (d: Draft) => ({
  enabled: d.enabled,
  required: d.required,
  label: d.label,
  help: d.help,
  options: d.sizes.map((s) => ({ id: s.id, label: s.label.trim(), lengthMm: Number(s.mm), ...(s.note.trim() ? { note: s.note.trim() } : {}) })),
  photoUrl: d.photoUrl,
});

function Editor({ brand }: { brand: AdminBrand }) {
  const [saved, setSaved] = useState<Draft>(() => draftFrom(readNeedleChoice(brand.needleChoice)));
  const [draft, setDraft] = useState<Draft>(saved);
  const [flash, showSaved, hideSaved] = useSavedFlash();
  const save = useSetupSave("saveNeedleChoiceAction");

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useDiscardGuard(dirty);

  const set = <K extends keyof Draft>(key: K) => (value: Draft[K]) => {
    hideSaved();
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const setSize = (i: number, patch: Partial<SizeDraft>) => set("sizes")(draft.sizes.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const removeSize = (i: number) => set("sizes")(draft.sizes.filter((_, j) => j !== i));
  const addSize = () => set("sizes")([...draft.sizes, { id: newId("n"), label: "", mm: "", note: "" }]);

  const errors = draft.sizes.map((s) => needleOptionError({ label: s.label, lengthMm: Number(s.mm) }));
  const valid = payloadOf(draft).options.filter((_, i) => !errors[i]);
  const blocked = draft.enabled && valid.length === 0;

  function onSave() {
    if (errors.some(Boolean)) {
      Alert.alert("Check your sizes", "Sizes with a problem are dropped when you save. Fix or remove them first.");
      return;
    }
    save.mutate(payloadOf(draft), {
      onSuccess: () => {
        setSaved(draft);
        showSaved();
      },
      onError: (e) => Alert.alert("Couldn't save the needle options", e.message),
    });
  }

  return (
    <FormPage footer={<SaveBar dirty={dirty} saving={save.isPending} saved={flash} disabled={blocked} onSave={onSave} />}>
      <Section title="At checkout">
        <Pill
          tone={draft.enabled ? "success" : "neutral"}
          icon={draft.enabled ? "eye-outline" : "eye-off-outline"}
          label={draft.enabled ? "Customers are asked" : "Not asked at checkout"}
        />
        <ToggleRow label="Ask customers to choose a needle size" value={draft.enabled} onChange={set("enabled")} />
        <ToggleRow
          label="Required"
          hint="When on, the order can't be placed without choosing. Orders placed in the app shop don't ask yet, so they go through without a size."
          value={draft.required}
          onChange={set("required")}
        />
        <Field label="Question" value={draft.label} onChangeText={set("label")} placeholder="Choose your needle size" maxLength={MAX_NEEDLE_QUESTION} />
        <Field label="Helper text (optional)" value={draft.help} onChangeText={set("help")} multiline maxLength={MAX_NEEDLE_HELP} />
        {blocked ? <Hint tone="warning">Add at least one size before turning this on.</Hint> : null}
      </Section>

      <Section title="Sizes" hint={`Enter the real needle length in millimetres (${MIN_NEEDLE_MM} to ${MAX_NEEDLE_MM}). It's used to draw the sizes to scale. 1/2 inch = 12.7 mm.`}>
        {draft.sizes.map((s, i) => (
          <SizeRow key={s.id} size={s} error={errors[i]} onChange={(patch) => setSize(i, patch)} onRemove={() => removeSize(i)} />
        ))}
        {draft.sizes.length < MAX_NEEDLE_OPTIONS ? <Button label="Add size" icon="add" variant="secondary" onPress={addSize} /> : null}
      </Section>

      <Section title="Real photo (optional)" hint="A photo of the actual needles side by side, shown under the drawing.">
        <ImageField kind="storefront" label="Needle photo" value={draft.photoUrl} onChange={(url) => set("photoUrl")(url)} />
      </Section>

      <Section title="Preview" hint="Drawn to scale, as customers see it at checkout.">
        <ScalePreview sizes={valid.map((o) => ({ label: o.label, mm: o.lengthMm, note: o.note }))} />
      </Section>
    </FormPage>
  );
}

function SizeRow({
  size,
  error,
  onChange,
  onRemove,
}: {
  size: SizeDraft;
  error: string | null;
  onChange: (patch: Partial<SizeDraft>) => void;
  onRemove: () => void;
}) {
  const t = useTheme();
  return (
    <View style={[styles.sizeRow, { borderColor: t.colors.border }]}>
      <View style={styles.sizeHead}>
        <View style={{ flex: 1 }}>
          <Field label="Size name" value={size.label} onChangeText={(label) => onChange({ label })} placeholder="e.g. 8 mm" maxLength={MAX_NEEDLE_LABEL} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove size ${size.label || ""}`.trim()}
          hitSlop={8}
          onPress={onRemove}
          style={styles.remove}
        >
          <Ionicons name="trash-outline" size={20} color={t.tone("danger").fg} />
        </Pressable>
      </View>
      <Field
        label="Length (mm)"
        value={size.mm}
        onChangeText={(mm) => onChange({ mm: mm.replace(",", ".") })}
        placeholder="8"
        keyboardType="decimal-pad"
        hint={Number(size.mm) > 0 ? `≈ ${mmToInchLabel(Number(size.mm))}` : undefined}
      />
      <Field label="Note (optional)" value={size.note} onChangeText={(note) => onChange({ note })} placeholder="e.g. Shorter · most common" maxLength={MAX_NEEDLE_LABEL} />
      {error ? <Hint tone="danger">{error}</Hint> : null}
    </View>
  );
}

function ScalePreview({ sizes }: { sizes: { label: string; mm: number; note?: string }[] }) {
  const t = useTheme();
  if (sizes.length === 0) return <Hint>Add at least one size with a valid length.</Hint>;
  const fractions = needleBarFractions(sizes.map((s) => s.mm));
  return (
    <View style={{ gap: SPACE.md }}>
      {sizes.map((s, i) => (
        <View key={`${s.label}-${i}`} style={{ gap: 4 }} accessible accessibilityLabel={`${s.label}, ${s.mm} millimetres`}>
          <AppText variant="bodyStrong">{s.label}</AppText>
          <View style={styles.needleTrack}>
            <View style={[styles.hub, { backgroundColor: t.brand.primary }]} />
            <View style={[styles.shaft, { width: `${Math.max(8, fractions[i] * 100) * 0.85}%`, backgroundColor: t.colors.textMuted }]} />
          </View>
          <AppText variant="caption" color="muted">
            {`${s.mm} mm · ${mmToInchLabel(s.mm)}${s.note ? ` · ${s.note}` : ""}`}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  sizeRow: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.lg, padding: SPACE.md, gap: SPACE.sm },
  sizeHead: { flexDirection: "row", alignItems: "flex-end", gap: SPACE.sm },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  needleTrack: { flexDirection: "row", alignItems: "center" },
  hub: { width: 22, height: 12, borderRadius: 3 },
  shaft: { height: 3, borderTopRightRadius: 2, borderBottomRightRadius: 2 },
});
