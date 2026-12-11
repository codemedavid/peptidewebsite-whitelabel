import { useState, type ReactElement } from "react";
import { FlatList, Pressable, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "@/theme/ThemeProvider";
import { RADIUS, SPACE, TOUCH } from "@/theme/tokens";
import { AppText } from "@/ui/primitives";
import { sizedImage } from "../../lib/catalog";
import { RAFFLE_GOLD, type RafflePhoto } from "../../lib/raffle";

/** Slides are square, never taller than this share of the screen. */
const SHEET_MAX_HEIGHT = 0.52;
const VIEWER_HEIGHT = 0.76;
const VIEWER_WIDTH = 0.92;
const SHEET_RADIUS = 20;
const VIEWER_RADIUS = 16;
const PHOTO_BG = "#ffffff";
const VIEWER_BG = "rgba(8,8,8,0.96)";
const DOT = 7;
const DOT_ACTIVE = 20;
const DOT_IDLE_DARK = "rgba(255,255,255,0.4)";

// ── shared pager ─────────────────────────────────────────────────────────────

interface PagerProps {
  photos: readonly RafflePhoto[];
  /** Page width (one photo per page). */
  pageWidth: number;
  initialIndex?: number;
  onIndex: (i: number) => void;
  renderPage: (photo: RafflePhoto, index: number) => ReactElement;
}

/** A horizontal paging list; reports the page the shopper settled on. */
function Pager({ photos, pageWidth, initialIndex = 0, onIndex, renderPage }: PagerProps) {
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, pageWidth));
    onIndex(Math.max(0, Math.min(photos.length - 1, i)));
  };
  return (
    <FlatList
      data={photos as RafflePhoto[]}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      keyExtractor={(p, i) => `${i}:${p.uri}`}
      getItemLayout={(_, i) => ({ length: pageWidth, offset: pageWidth * i, index: i })}
      // Jumps straight to the tapped photo: never an animated scroll (and
      // nothing here scrolls by itself, so reduce-motion has no motion to skip).
      initialScrollIndex={Math.min(initialIndex, Math.max(0, photos.length - 1))}
      onMomentumScrollEnd={settle}
      renderItem={({ item, index }) => <View style={{ width: pageWidth }}>{renderPage(item, index)}</View>}
      style={{ width: pageWidth, flexGrow: 0 }}
    />
  );
}

/** Pill dots (active = 20px gold) and "2 / 5"; nothing for a single photo. */
function PagerStatus({ name, index, count, onDark }: { name: string; index: number; count: number; onDark?: boolean }) {
  const t = useTheme();
  const idle = onDark ? DOT_IDLE_DARK : t.colors.border;
  const text = onDark ? "#ffffff" : t.colors.text;
  return (
    <View style={styles.status}>
      <AppText variant="bodyStrong" color={text} numberOfLines={1} style={styles.name}>{name}</AppText>
      {count > 1 ? (
        <>
          <View style={styles.dots} accessible={false} importantForAccessibility="no-hide-descendants">
            {Array.from({ length: count }, (_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  { width: i === index ? DOT_ACTIVE : DOT, backgroundColor: i === index ? RAFFLE_GOLD : idle },
                ]}
              />
            ))}
          </View>
          <View accessible accessibilityLabel={`Photo ${index + 1} of ${count}`}>
            <AppText variant="label" color={onDark ? "rgba(255,255,255,0.78)" : t.colors.textMuted} style={styles.count}>
              {`${index + 1} / ${count}`}
            </AppText>
          </View>
        </>
      ) : null}
    </View>
  );
}

function photoSrc(uri: string, px: number): string | null {
  return sizedImage(uri, Math.round(px * 2));
}

// ── sheet carousel ───────────────────────────────────────────────────────────

interface PrizeCarouselProps {
  photos: readonly RafflePhoto[];
  /** The width the carousel fills (the sheet's content width). */
  width: number;
  onOpen: (index: number) => void;
}

/** The raffle sheet's prize photos: one big swipeable square, then name · dots · count. */
export function PrizeCarousel({ photos, width, onOpen }: PrizeCarouselProps) {
  const { height } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const size = Math.round(Math.min(width, height * SHEET_MAX_HEIGHT));
  const current = photos[Math.min(index, photos.length - 1)];
  if (!current) return null;
  return (
    <View style={styles.block}>
      <Pager
        photos={photos}
        pageWidth={width}
        onIndex={setIndex}
        renderPage={(p, i) => (
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={`${p.prize}, photo ${i + 1} of ${photos.length}`}
            accessibilityHint="Opens the photo full screen"
            onPress={() => onOpen(i)}
            style={({ pressed }) => [styles.center, pressed ? { opacity: 0.9 } : null]}
          >
            <View style={[styles.frame, { width: size, height: size, borderRadius: SHEET_RADIUS }]}>
              <Image source={{ uri: photoSrc(p.uri, size) ?? p.uri }} style={StyleSheet.absoluteFill} contentFit="contain" recyclingKey={p.uri} />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.innerBorder, { borderRadius: SHEET_RADIUS }]} />
            </View>
          </Pressable>
        )}
      />
      <PagerStatus name={current.prize} index={index} count={photos.length} />
    </View>
  );
}

// ── full-screen viewer ───────────────────────────────────────────────────────

interface PrizeViewerProps {
  photos: readonly RafflePhoto[];
  startIndex: number;
  onClose: () => void;
}

/**
 * The prize photos full screen on a near-black backdrop, starting at the
 * tapped one. Tapping outside the photo or the × closes it (the sheet's
 * Modal routes Android back here first).
 */
export function PrizeViewer({ photos, startIndex, onClose }: PrizeViewerProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(startIndex);
  const w = Math.round(width * VIEWER_WIDTH);
  const h = Math.round(height * VIEWER_HEIGHT);
  const current = photos[Math.min(index, photos.length - 1)];
  if (!current) return null;
  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { backgroundColor: VIEWER_BG }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close photos" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View pointerEvents="box-none" style={[styles.viewerBody, { paddingTop: insets.top + TOUCH, paddingBottom: insets.bottom + SPACE.lg }]}>
        <Pager
          photos={photos}
          pageWidth={width}
          initialIndex={startIndex}
          onIndex={setIndex}
          renderPage={(p, i) => (
            // The page outside the photo closes; the photo itself does not.
            <Pressable accessible={false} onPress={onClose} style={styles.center}>
              <Pressable
                accessibilityRole="image"
                accessibilityLabel={`${p.prize}, photo ${i + 1} of ${photos.length}`}
                onPress={() => undefined}
                style={[styles.frame, { width: w, height: h, borderRadius: VIEWER_RADIUS }]}
              >
                <Image source={{ uri: photoSrc(p.uri, w) ?? p.uri }} style={StyleSheet.absoluteFill} contentFit="contain" recyclingKey={p.uri} />
              </Pressable>
            </Pressable>
          )}
        />
        <View style={{ width: w }}>
          <PagerStatus name={current.prize} index={index} count={photos.length} onDark />
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close photo"
        hitSlop={8}
        onPress={onClose}
        style={[styles.close, { top: insets.top + SPACE.sm, right: insets.right + SPACE.sm }]}
      >
        <Ionicons name="close" size={28} color="#ffffff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: SPACE.md },
  center: { alignItems: "center", justifyContent: "center" },
  frame: { backgroundColor: PHOTO_BG, overflow: "hidden" },
  innerBorder: { borderWidth: 2, borderColor: RAFFLE_GOLD },
  status: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  name: { flex: 1, fontSize: 16, fontWeight: "700" },
  dots: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { height: DOT, borderRadius: RADIUS.pill },
  count: { fontVariant: ["tabular-nums"] },
  viewerBody: { flex: 1, alignItems: "center", justifyContent: "center", gap: SPACE.lg },
  close: { position: "absolute", width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
});
