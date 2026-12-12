import { View } from "react-native";

type Props = {
  color: string;
  /** Height in dp; the width follows. */
  size?: number;
};

/**
 * A bookmark ribbon drawn with borders, so it takes the theme's ink and needs
 * no icon font: two side bands meeting in the middle, with a V notch cut out
 * at the bottom.
 */
export function Ribbon({ color, size = 16 }: Props) {
  const half = Math.round(size * 0.35);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 0,
        height: size,
        borderLeftWidth: half,
        borderRightWidth: half,
        borderBottomWidth: Math.round(size * 0.3),
        borderLeftColor: color,
        borderRightColor: color,
        borderBottomColor: "transparent",
      }}
    />
  );
}
