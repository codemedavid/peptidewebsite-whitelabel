import { useRef, useState } from "react";
import { Alert, Share, View } from "react-native";
import { EditorSheet, Hint } from "../setup/ui";
import { ProductPicker, type ProductOption } from "./ReviewEditor";
import {
  MAX_VIDEO_NOTE,
  MAX_VIDEO_PRODUCTS,
  MAX_VIDEO_TITLE,
  MAX_VIDEO_URL,
  normalizeVideoUrl,
  providerLabel,
  videoProvider,
  type ReconVideo,
} from "./info-hub";
import { VideoPickError, pickReconVideo, uploadReconVideo } from "./video-upload";
import { Field } from "@/ui/inputs";
import { AppText, Button, Pill } from "@/ui/primitives";

/**
 * One reconstitution video's form (the website's add/edit card in
 * AdminReconVideos): a link (pasted, or a camera-roll upload that fills it in),
 * a title, the products it's for and an optional note. "Done" hands the row
 * back; the screen's Save publishes the whole list.
 */
export function VideoEditor({
  initial,
  isNew,
  products,
  productsError,
  shareUrl,
  onCancel,
  onDone,
}: {
  initial: ReconVideo;
  isNew: boolean;
  products: ProductOption[];
  productsError: string | null;
  /** The saved video's public link, or null until it has been saved. */
  shareUrl: string | null;
  onCancel: () => void;
  onDone: (row: ReconVideo) => void;
}) {
  const [url, setUrl] = useState(initial.url);
  const [title, setTitle] = useState(initial.title);
  const [note, setNote] = useState(initial.note ?? "");
  const [productIds, setProductIds] = useState<string[]>(initial.productIds);
  const [uploading, setUploading] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const provider = url.trim() ? videoProvider(url) : null;
  const linkError = url.trim() && !provider ? "That isn't a link we can play. Paste a full http(s) link." : null;
  const canSave = !!provider && title.trim() !== "" && !uploading;
  const dirty =
    isNew ||
    url !== initial.url ||
    title !== initial.title ||
    note !== (initial.note ?? "") ||
    JSON.stringify(productIds) !== JSON.stringify(initial.productIds);

  const toggleProduct = (pid: string) =>
    setProductIds((prev) =>
      prev.includes(pid) ? prev.filter((x) => x !== pid) : prev.length >= MAX_VIDEO_PRODUCTS ? prev : [...prev, pid],
    );

  async function onUpload() {
    if (uploading) return;
    let picked;
    try {
      picked = await pickReconVideo();
    } catch (e) {
      Alert.alert("Couldn't use that video", e instanceof VideoPickError ? e.message : "Please try another one.");
      return;
    }
    if (!picked) return;
    const controller = new AbortController();
    abort.current = controller;
    setUploading(true);
    try {
      const hosted = await uploadReconVideo(picked, controller.signal);
      setUrl(hosted);
      setTitle((t) => (t.trim() ? t : picked.title.slice(0, MAX_VIDEO_TITLE)));
    } catch (e) {
      if (!controller.signal.aborted) {
        Alert.alert("Upload failed", e instanceof Error ? e.message : "Please try again, or paste a YouTube link instead.");
      }
    } finally {
      abort.current = null;
      setUploading(false);
    }
  }

  const cancel = () => {
    abort.current?.abort();
    onCancel();
  };

  return (
    <EditorSheet
      visible
      title={isNew ? "Add video" : "Edit video"}
      saveLabel="Done"
      canSave={canSave}
      dirty={dirty}
      onCancel={cancel}
      onSave={() =>
        onDone({
          id: initial.id,
          title: title.trim(),
          url: normalizeVideoUrl(url) ?? url.trim(),
          productIds,
          ...(note.trim() ? { note: note.trim() } : {}),
        })
      }
    >
      <Field
        label="Video link"
        value={url}
        onChangeText={setUrl}
        placeholder="YouTube, Facebook, TikTok, Vimeo or Google Drive link"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        maxLength={MAX_VIDEO_URL}
        editable={!uploading}
        error={linkError}
      />
      {provider ? <Pill tone="success" icon="checkmark-circle-outline" size="sm" label={`Plays as: ${providerLabel(provider)}`} /> : null}
      <View style={{ gap: 6 }}>
        <Button
          label={uploading ? "Uploading video…" : "Upload a video from my phone"}
          icon="cloud-upload-outline"
          variant="secondary"
          loading={uploading}
          disabled={uploading}
          onPress={() => void onUpload()}
        />
        <Hint>
          {uploading
            ? "Keep the app open until the upload finishes. Big videos can take a few minutes."
            : "MP4 or MOV, up to 100 MB. For longer videos, upload to YouTube and paste the link."}
        </Hint>
      </View>

      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. How to reconstitute Tirzepatide 10mg" maxLength={MAX_VIDEO_TITLE} />
      <Field
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="e.g. Use 2 ml bacteriostatic water"
        multiline
        maxLength={MAX_VIDEO_NOTE}
      />
      <ProductPicker
        products={products}
        error={productsError}
        selected={productIds}
        onToggle={toggleProduct}
        max={MAX_VIDEO_PRODUCTS}
        hint="Tick the products this video is for. Customers can filter by product, and those products show a “How to reconstitute” button."
      />
      {!canSave && !uploading ? <Hint>Add a working link (or upload a video) and a title to continue.</Hint> : null}

      {shareUrl ? (
        <View style={{ gap: 6 }}>
          <AppText variant="label" color="muted">
            Share link
          </AppText>
          <AppText variant="caption" selectable>
            {shareUrl}
          </AppText>
          <Button label="Share this video" icon="share-outline" variant="ghost" onPress={() => void Share.share({ message: shareUrl }).catch(() => undefined)} />
        </View>
      ) : null}
    </EditorSheet>
  );
}
