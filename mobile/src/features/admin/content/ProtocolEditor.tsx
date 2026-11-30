import { useState } from "react";
import { View } from "react-native";
import { str, type Row } from "../setup/rules";
import { ChoicePills, EditorSheet, Hint, Section } from "../setup/ui";
import { GalleryEditor } from "./parts";
import {
  MAX_PROTOCOL_FIELD,
  MAX_PROTOCOL_IMAGES,
  MAX_PROTOCOL_NAME,
  MAX_PROTOCOL_STORAGE,
  protocolImages,
  protocolMode,
  type ProtocolMode,
} from "./rules";
import { ImageField } from "../setup/ImageField";
import { PROTOCOL_DETAIL_LIMITS, detailsDraft, detailsPayload, type DetailsDraft } from "./info-hub";
import { Field } from "@/ui/inputs";

const MODES: { key: ProtocolMode; label: string }[] = [
  { key: "details", label: "Type the details" },
  { key: "image", label: "Upload an image" },
];

/**
 * One protocol's form (the web's editor card in AdminProtocolsManager). "Done"
 * hands the edited row back to the list; the list's Save Changes persists it.
 */
export function ProtocolEditor({
  initial,
  isNew,
  categories,
  detailsEnabled = false,
  onCancel,
  onDone,
}: {
  initial: Row;
  isNew: boolean;
  categories: string[];
  /** FEATURES.STORE_PROTOCOL_DETAILS (brand.protocolDetailsEntitled). Off → the
   *  saved detail fields ride along untouched via `...initial`. */
  detailsEnabled?: boolean;
  onCancel: () => void;
  onDone: (row: Row) => void;
}) {
  const startNotes = Array.isArray(initial.notes) ? initial.notes.map((n) => String(n ?? "")).join("\n") : "";
  const [name, setName] = useState(str(initial.name));
  const [category, setCategory] = useState(str(initial.category));
  const [mode, setMode] = useState<ProtocolMode>(protocolMode(initial));
  const [dosage, setDosage] = useState(str(initial.dosage));
  const [frequency, setFrequency] = useState(str(initial.frequency));
  const [duration, setDuration] = useState(str(initial.duration));
  const [notes, setNotes] = useState(startNotes);
  const [storage, setStorage] = useState(str(initial.storage));
  const [images, setImages] = useState<string[]>(() => protocolImages(initial));
  const [startDetails] = useState<DetailsDraft>(() => detailsDraft(initial));
  const [details, setDetails] = useState<DetailsDraft>(startDetails);
  const setDetail = (key: keyof DetailsDraft) => (value: string) => setDetails((d) => ({ ...d, [key]: value }));

  // A category saved before the list changed still shows (and stays) selected.
  const options = (category && !categories.includes(category) ? [category, ...categories] : categories).map((c) => ({ key: c, label: c }));
  const dirty =
    isNew ||
    name !== str(initial.name) ||
    category !== str(initial.category) ||
    mode !== protocolMode(initial) ||
    dosage !== str(initial.dosage) ||
    frequency !== str(initial.frequency) ||
    duration !== str(initial.duration) ||
    notes !== startNotes ||
    storage !== str(initial.storage) ||
    JSON.stringify(images) !== JSON.stringify(protocolImages(initial)) ||
    JSON.stringify(details) !== JSON.stringify(startDetails);

  const gallery = (hint: string) => (
    <View style={{ gap: 8 }}>
      <Hint>{hint}</Hint>
      <GalleryEditor images={images} max={MAX_PROTOCOL_IMAGES} label={name || "protocol"} onChange={setImages} />
    </View>
  );

  return (
    <EditorSheet
      visible
      title={isNew ? "Add Protocol" : "Edit Protocol"}
      saveLabel="Done"
      canSave
      dirty={dirty}
      onCancel={onCancel}
      onSave={() =>
        onDone({
          ...initial,
          name,
          category,
          mode,
          dosage,
          frequency,
          duration,
          // "Notes (one per line)" — the web drops blank lines.
          notes: notes.split("\n").filter(Boolean),
          storage,
          images,
          ...(detailsEnabled ? detailsPayload(details) : {}),
        })
      }
    >
      <Field label="Protocol name" value={name} onChangeText={setName} placeholder="Protocol name" maxLength={MAX_PROTOCOL_NAME} />
      {options.length > 0 ? <ChoicePills label="Category" options={options} value={category} onChange={setCategory} /> : null}
      <Section title="How do you want to show this protocol?" hint="Choose one: type out the details, or upload a single image (e.g. a dosing chart) that says it all.">
        <ChoicePills label="Presentation" options={MODES} value={mode} onChange={setMode} />
      </Section>

      {mode === "image" ? (
        <Section title="Protocol images">
          {gallery(
            `Upload one or more images (e.g. dosing charts or infographics). They replace the typed details on the public page. Up to ${MAX_PROTOCOL_IMAGES} images (JPG, PNG, WebP, max 10 MB each).`,
          )}
        </Section>
      ) : (
        <>
          <Field label="Dosage" value={dosage} onChangeText={setDosage} placeholder="e.g. 1-2mg daily" maxLength={MAX_PROTOCOL_FIELD} />
          <Field label="Frequency" value={frequency} onChangeText={setFrequency} placeholder="e.g. Once weekly" maxLength={MAX_PROTOCOL_FIELD} />
          <Field label="Duration" value={duration} onChangeText={setDuration} placeholder="e.g. 8-12 weeks" maxLength={MAX_PROTOCOL_FIELD} />
          <Field label="Notes (one per line)" value={notes} onChangeText={setNotes} placeholder={"Note 1\nNote 2\nNote 3"} multiline />
          <Field
            label="Storage instructions"
            value={storage}
            onChangeText={setStorage}
            placeholder="e.g. Refrigerate at 2-8°C…"
            maxLength={MAX_PROTOCOL_STORAGE}
          />
          <Section title="Images (optional)">
            {gallery(`Add supporting images shown below the details on the public page. Up to ${MAX_PROTOCOL_IMAGES}.`)}
          </Section>
        </>
      )}

      {detailsEnabled ? (
        <Section
          title="Product guide page"
          hint="Shown on this protocol's own page (its share link): a photo, what it is, how to use it, precautions and storage. Leave any part blank to hide it."
        >
          <ImageField kind="storefront" label="Product photo" value={details.photo} onChange={(url) => setDetail("photo")(url)} />
          <Field
            label="Short description"
            value={details.summary}
            onChangeText={setDetail("summary")}
            placeholder="e.g. Once-weekly support for appetite control"
            maxLength={PROTOCOL_DETAIL_LIMITS.summary}
          />
          <Field
            label="General information"
            value={details.overview}
            onChangeText={setDetail("overview")}
            placeholder="What this product is and what it's for"
            multiline
            maxLength={PROTOCOL_DETAIL_LIMITS.overview}
          />
          <Field
            label="How to use (one step per line)"
            value={details.steps}
            onChangeText={setDetail("steps")}
            placeholder={"Wipe the vial top with alcohol\nDraw the dose\nInject into the belly area"}
            multiline
          />
          <Field
            label="Precautions / warnings (one per line)"
            value={details.precautions}
            onChangeText={setDetail("precautions")}
            placeholder={"Not for pregnant or breastfeeding women\nStop use and consult a doctor if…"}
            multiline
          />
          <Field
            label="Storage after reconstitution"
            value={details.storageAfter}
            onChangeText={setDetail("storageAfter")}
            placeholder="e.g. Keep refrigerated, use within 28 days"
            maxLength={PROTOCOL_DETAIL_LIMITS.storageAfter}
          />
        </Section>
      ) : null}
    </EditorSheet>
  );
}
