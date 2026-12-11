import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "@/theme/ThemeProvider";
import { RAFFLE_GOLD } from "../../lib/raffle";
import { ProductImage } from "../ShopUI";

const RING = 2;

interface PrizeCircleProps {
  image?: string | null;
  size: number;
  /** Screen-reader name; omit when the prize is named next to it. */
  label?: string;
}

/** A round prize photo in a gold ring (a gift icon when the prize has no photo). */
export function PrizeCircle({ image, size, label }: PrizeCircleProps) {
  const t = useTheme();
  const inner = size - RING * 2;
  return (
    <View
      accessible={!!label}
      accessibilityRole={label ? "image" : undefined}
      accessibilityLabel={label}
      style={[styles.ring, { width: size, height: size, borderRadius: size / 2, borderColor: RAFFLE_GOLD, backgroundColor: t.colors.surface }]}
    >
      {image ? (
        <ProductImage uri={image} width={inner} style={{ width: inner, height: inner, borderRadius: inner / 2 }} />
      ) : (
        <Ionicons name="gift" size={Math.round(size * 0.45)} color={RAFFLE_GOLD} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { borderWidth: RING, alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
