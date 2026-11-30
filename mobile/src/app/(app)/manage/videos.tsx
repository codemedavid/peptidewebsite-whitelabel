import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, Stack } from "expo-router";
import { useSignedIn } from "@/auth/SessionProvider";
import type { AdminBrand } from "@/features/admin/bridge";
import { useCatalogProducts } from "@/features/admin/catalog/hooks";
import { useAdminBrand, useSetupSave } from "@/features/admin/setup/data";
import { newId } from "@/features/admin/setup/rules";
import { FormPage, Hint, ItemCard, Loadable, SaveBar, Section, ToggleRow, confirmDelete, useDiscardGuard, useSavedFlash } from "@/features/admin/setup/ui";
import { VideoEditor } from "@/features/admin/content/VideoEditor";
import {
  MAX_PAGE_INTRO,
  MAX_PAGE_TITLE,
  MAX_RECON_VIDEOS,
  MAX_SAFETY_LINES,
  linesOf,
  providerLabel,
  readReconPage,
  readReconVideos,
  videoLinkKeys,
  videoProvider,
  videoShareUrl,
  type ReconVideo,
} from "@/features/admin/content/info-hub";
import { useTheme } from "@/theme/ThemeProvider";
import { Field } from "@/ui/inputs";
import { Button, Pill } from "@/ui/primitives";

/**
 * The website's Reconstitution Videos (AdminReconVideos → saveReconVideosAction):
 * per-product how-to videos with safety reminders. The operator grants the
 * feature (brand.reconVideosEntitled); the owner adds videos by link or by
 * uploading from the phone. Edits collect locally and go up with Save.
 */
export default function VideosScreen() {
  const brand = useAdminBrand();
  return (
    <>
      <Stack.Screen options={{ title: "Reconstitution videos" }} />
      <Loadable query={brand}>
        {/* Not granted → this screen doesn't exist for the store: the menu
            already hides it (server menu, isAdminViewVisible), and a stale
            link bounces back to More, like the website's dashboard bounce. */}
        {(b) => (b.reconVideosEntitled === true ? <Editor brand={b} /> : <Redirect href="/more" />)}
      </Loadable>
    </>
  );
}

type Draft = { videos: ReconVideo[]; title: string; intro: string; safety: string; showPage: boolean };

function draftFrom(brand: AdminBrand): Draft {
  const videos = readReconVideos(brand.reconVideos);
  const page = readReconPage(brand.reconVideosPage);
  return {
    videos,
    title: page.title,
    intro: page.intro,
    safety: page.safety.join("\n"),
    // Hidden while empty server-side, so a store with no videos yet starts ON:
    // the page appears with the first saved video (website behaviour).
    showPage: brand.showPageVideos === true || videos.length === 0,
  };
}

type Editing = { row: ReconVideo; isNew: boolean };

function Editor({ brand }: { brand: AdminBrand }) {
  const { me } = useSignedIn();
  const products = useCatalogProducts(brand);
  const options = (products.data ?? []).map((p) => ({ id: p.id, name: p.name }));
  const productName = (id: string) => options.find((p) => p.id === id)?.name;
  const [saved, setSaved] = useState<Draft>(() => draftFrom(brand));
  const [draft, setDraft] = useState<Draft>(saved);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [flash, showSaved, hideSaved] = useSavedFlash();
  const save = useSetupSave("saveReconVideosAction");

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useDiscardGuard(dirty);

  // Share links come from the SAVED list (what the live site knows about).
  const savedKeys = videoLinkKeys(saved.videos.map((v) => v.title));
  const shareUrlFor = (id: string): string | null => {
    const i = saved.videos.findIndex((v) => v.id === id);
    return i >= 0 ? videoShareUrl(me.store.websiteUrl, savedKeys[i]) : null;
  };

  const set = <K extends keyof Draft>(key: K) => (value: Draft[K]) => {
    hideSaved();
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const setVideos = (videos: ReconVideo[]) => set("videos")(videos);
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= draft.videos.length) return;
    const next = [...draft.videos];
    [next[i], next[j]] = [next[j], next[i]];
    setVideos(next);
  };

  const safetyCount = linesOf(draft.safety).length;
  const atCap = draft.videos.length >= MAX_RECON_VIDEOS;

  function onSave() {
    const payload = {
      videos: draft.videos,
      page: { title: draft.title, intro: draft.intro, safety: linesOf(draft.safety) },
      showPage: draft.showPage,
    };
    save.mutate(payload, {
      onSuccess: () => {
        setSaved(draft);
        showSaved();
      },
      onError: (e) => Alert.alert("Couldn't save your videos", e.message),
    });
  }

  return (
    <>
      <FormPage footer={<SaveBar dirty={dirty} saving={save.isPending} saved={flash} onSave={onSave} />}>
        <Section title="Videos" hint="Add a video by pasting a link or uploading one from your phone. Tick the products each video is for.">
          {draft.videos.length === 0 ? <Hint>No videos yet. The page stays hidden from customers until you save your first one.</Hint> : null}
          {draft.videos.map((v, i) => {
            const provider = videoProvider(v.url);
            const names = v.productIds.map((id) => productName(id) ?? "Removed product");
            return (
              <ItemCard
                key={v.id}
                title={v.title || "Untitled video"}
                lines={[names.length ? `For: ${names.join(", ")}` : "Not linked to a product", v.note]}
                badges={
                  <View style={styles.badges}>
                    {provider ? <Pill tone="neutral" size="sm" label={providerLabel(provider)} /> : null}
                    <MoveButtons first={i === 0} last={i === draft.videos.length - 1} title={v.title} onMove={(dir) => move(i, dir)} />
                  </View>
                }
                onEdit={() => setEditing({ row: v, isNew: false })}
                onDelete={() => confirmDelete("Remove this video from your page?", () => setVideos(draft.videos.filter((x) => x.id !== v.id)))}
              />
            );
          })}
          <Button
            label="Add video"
            icon="add"
            variant="secondary"
            disabled={atCap}
            onPress={() => setEditing({ row: { id: newId("v"), title: "", url: "", productIds: [] }, isNew: true })}
          />
          {atCap ? <Hint tone="warning">{`You've reached the limit of ${MAX_RECON_VIDEOS} videos.`}</Hint> : null}
        </Section>

        <Section title="Page">
          <ToggleRow
            label="Show the Videos page on my store"
            hint="Turn off to hide the page and its menu link without deleting your videos."
            value={draft.showPage}
            onChange={set("showPage")}
          />
          <Field label="Page title" value={draft.title} onChangeText={set("title")} placeholder="Reconstitution Videos" maxLength={MAX_PAGE_TITLE} />
          <Field label="Intro" value={draft.intro} onChangeText={set("intro")} multiline maxLength={MAX_PAGE_INTRO} />
        </Section>

        <Section title="Safety reminders" hint="Shown in a box above the videos. One reminder per line.">
          <Field
            label="Reminders"
            value={draft.safety}
            onChangeText={set("safety")}
            multiline
            hint={`${safetyCount}/${MAX_SAFETY_LINES} reminders.`}
            error={safetyCount > MAX_SAFETY_LINES ? `Only the first ${MAX_SAFETY_LINES} are kept.` : null}
          />
        </Section>
      </FormPage>

      {editing ? (
        <VideoEditor
          initial={editing.row}
          isNew={editing.isNew}
          products={options}
          productsError={products.error ? products.error.message : null}
          shareUrl={editing.isNew ? null : shareUrlFor(editing.row.id)}
          onCancel={() => setEditing(null)}
          onDone={(row) => {
            setVideos(editing.isNew ? [...draft.videos, row] : draft.videos.map((v) => (v.id === row.id ? row : v)));
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}

function MoveButtons({ first, last, title, onMove }: { first: boolean; last: boolean; title: string; onMove: (dir: -1 | 1) => void }) {
  const t = useTheme();
  const arrow = (dir: -1 | 1, disabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Move ${title || "video"} ${dir < 0 ? "up" : "down"}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={() => onMove(dir)}
      style={[styles.arrow, { borderColor: t.colors.border, opacity: disabled ? 0.35 : 1 }]}
    >
      <Ionicons name={dir < 0 ? "chevron-up" : "chevron-down"} size={16} color={t.colors.text} />
    </Pressable>
  );
  return (
    <View style={styles.arrows}>
      {arrow(-1, first)}
      {arrow(1, last)}
    </View>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  arrows: { flexDirection: "row", gap: 6 },
  arrow: { width: 32, height: 32, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
});
