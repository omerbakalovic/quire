import { Pressable, View } from "react-native";

import { t } from "@/i18n";
import { goRegionFrame, type Activation, type GoRegion } from "@/settings/bookmark-region";
import { Ribbon } from "@/ui/Ribbon";

import { useGoTaps } from "./useGoTaps";

type Props = {
  region: GoRegion;
  size: number;
  activation: Activation;
  width: number;
  height: number;
  insets: { top: number; bottom: number; left: number; right: number };
  /** The book has a bookmark: the corner region then shows a faint ribbon, like one left in a printed book. */
  marked: boolean;
  /** The colour of the faint ribbon: the page's muted ink. */
  ink: string;
  onGo: () => void;
  onHint: () => void;
};

/**
 * The dedicated Go-to-bookmark strip (C7b). It sits above the page, so taps
 * in it never reach the page's tap zones and never turn a page; everywhere
 * else the page takes touches exactly as before.
 */
export function BookmarkRegion({ region, size, activation, width, height, insets, marked, ink, onGo, onHint }: Props) {
  const press = useGoTaps(activation, onGo, onHint);
  const frame = goRegionFrame(region, size, width, height, insets);
  if (!frame) return null;
  const strings = t().book;
  return (
    <Pressable
      onPress={press}
      accessibilityRole="button"
      accessibilityLabel={strings.markGo}
      accessibilityHint={activation === "doubleTap" ? strings.markDoubleTapHint : undefined}
      style={{ position: "absolute", ...frame }}
    >
      {region === "topRight" && marked ? (
        <View pointerEvents="none" style={{ position: "absolute", top: 0, right: Math.round(frame.width / 4), opacity: 0.55 }}>
          <Ribbon color={ink} size={Math.round(frame.height / 2.2)} />
        </View>
      ) : null}
    </Pressable>
  );
}
