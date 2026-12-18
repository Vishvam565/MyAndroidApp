import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";

import { useAppPalette } from "@/constants/palette";

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const p = useAppPalette();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: p.card,
          borderColor: p.border,
          shadowColor: p.primary,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Badge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "primary" | "success" | "warning" | "danger";
}) {
  const p = useAppPalette();
  const bgMap = {
    neutral: p.cardMuted,
    primary: p.primarySoft,
    success: p.successSoft,
    warning: p.warningSoft,
    danger: p.dangerSoft,
  };
  const fgMap = {
    neutral: p.textSecondary,
    primary: p.primary,
    success: p.success,
    warning: p.warning,
    danger: p.danger,
  };

  return (
    <View style={[styles.badge, { backgroundColor: bgMap[tone] }]}>
      <Text style={[styles.badgeText, { color: fgMap[tone] }]}>{label}</Text>
    </View>
  );
}

export function ProgressBar({
  value,
  target,
  color,
  trackColor,
  height = 8,
}: {
  value: number;
  target?: number;
  color?: string;
  trackColor?: string;
  height?: number;
}) {
  const p = useAppPalette();
  const clamped = Math.max(0, Math.min(100, value));
  const barColor =
    color ?? (target !== undefined && clamped < target ? p.danger : p.success);

  return (
    <View
      style={[
        styles.progressTrack,
        { backgroundColor: trackColor ?? p.cardMuted, height },
      ]}
    >
      <View
        style={[
          styles.progressFill,
          { width: `${clamped}%`, backgroundColor: barColor, height },
        ]}
      />
    </View>
  );
}

export function ActionButton({
  title,
  onPress,
  variant = "primary",
  icon,
  disabled = false,
  numberOfLines = 2,
  adjustsFontSizeToFit = false,
  style,
  textStyle,
}: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "outline" | "danger";
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  numberOfLines?: number;
  adjustsFontSizeToFit?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const p = useAppPalette();
  const bg =
    variant === "primary"
      ? p.accent
      : variant === "danger"
        ? p.danger
        : variant === "secondary"
          ? p.primarySoft
          : "transparent";

  const fg =
    variant === "primary"
      ? p.accentText
      : variant === "danger"
        ? p.mode === "dark"
          ? p.accentText
          : "#FFFFFF"
        : variant === "secondary"
          ? p.primary
          : p.text;

  const borderColor = variant === "outline" ? p.border : "transparent";

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor:
            variant === "primary" && pressed ? p.accentHover : bg,
          borderColor,
          borderWidth: variant === "outline" ? 1 : 0,
          opacity: disabled ? 0.5 : pressed ? 0.88 : 1,
        },
        {
          transform: [{ scale: pressed && !disabled ? 0.98 : 1 }],
        },
        style,
      ]}
    >
      {variant === "primary" ? (
        <Image
          source={
            p.mode === "dark"
              ? require("@/assets/images/dark-button-gradient.png")
              : require("@/assets/images/green-hero-gradient.png")
          }
          contentFit="cover"
          style={styles.gradient}
        />
      ) : null}
      {icon ? <Ionicons name={icon} size={17} color={fg} style={styles.buttonIcon} /> : null}
      <Text
        style={[styles.buttonText, { color: fg }, textStyle]}
        numberOfLines={numberOfLines}
        adjustsFontSizeToFit={adjustsFontSizeToFit}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const p = useAppPalette();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? p.primary : p.cardMuted,
          borderColor: selected ? p.primary : p.border,
        },
      ]}
    >
      <Text
        style={[
          styles.chipText,
          { color: selected ? p.accentText : p.textSecondary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function SectionTitle({
  title,
  rightText,
  onRightPress,
  style,
}: {
  title: string;
  rightText?: string;
  onRightPress?: () => void;
  style?: StyleProp<TextStyle>;
}) {
  const p = useAppPalette();
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: p.text }, style]}>
        {title}
      </Text>
      {rightText && onRightPress ? (
        <Pressable accessibilityRole="button" onPress={onRightPress} hitSlop={8}>
          <Text style={[styles.sectionAction, { color: p.primary }]}>
            {rightText}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  actionTitle,
  onAction,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  actionTitle?: string;
  onAction?: () => void;
}) {
  const p = useAppPalette();
  return (
    <Card style={styles.emptyCard}>
      <View style={[styles.emptyIconWrap, { backgroundColor: p.primarySoft }]}>
        <Ionicons name={icon} size={28} color={p.primary} />
      </View>
      <Text style={[styles.emptyTitle, { color: p.text }]}>{title}</Text>
      <Text style={[styles.emptyMessage, { color: p.textSecondary }]}>
        {message}
      </Text>
      {actionTitle && onAction ? (
        <ActionButton
          title={actionTitle}
          onPress={onAction}
          style={{ marginTop: 12 }}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.045,
    shadowRadius: 12,
    elevation: 1,
  },
  gradient: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    alignSelf: "flex-start",
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  progressTrack: {
    width: "100%",
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    borderRadius: 999,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 999,
    overflow: "hidden",
  },
  buttonIcon: {
    flexShrink: 0,
  },
  buttonText: {
    fontSize: 14,
    fontWeight: "700",
    flexShrink: 1,
    textAlign: "center",
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    marginTop: 6,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  sectionAction: {
    fontSize: 13,
    fontWeight: "600",
  },
  emptyCard: {
    alignItems: "center",
    paddingVertical: 28,
    paddingHorizontal: 20,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyMessage: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 19,
  },
});
