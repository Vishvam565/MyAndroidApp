import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Chip, EmptyState } from "@/components/attend/UiPrimitives";
import { useAppPalette } from "@/constants/palette";
import { RADII, SPACING, TYPOGRAPHY } from "@/constants/tokens";
import {
  useAttendanceActions,
  useAttendanceNotifications,
} from "@/context/AttendanceContext";
import {
  filterNotificationsByCategory,
  getNotificationCategoryIcon,
  getNotificationCategoryLabel,
  NOTIFICATION_CATEGORIES,
  resolveSafeNotificationRoute,
  type NotificationFilterCategory,
} from "@/services/notificationEngine";
import type { AppNotification } from "@/types/domain";

type ViewableToken = { isViewable: boolean; item?: unknown };

const NOTIFICATION_VIEWABILITY_CONFIG = {
  itemVisiblePercentThreshold: 60,
  minimumViewTime: 600,
};

function formatNotificationTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timePart = date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (sameDay) return `Today • ${timePart}`;

  const datePart = date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });
  return `${datePart} • ${timePart}`;
}

export default function NotificationsScreen() {
  const p = useAppPalette();
  const cardBorderColor = p.mode === "dark" ? "#343D31" : "#D8E0D2";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { notifications, unreadNotificationCount } = useAttendanceNotifications();
  const {
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification,
    clearNotifications,
  } = useAttendanceActions();

  const [selectedCategory, setSelectedCategory] =
    useState<NotificationFilterCategory>("all");

  const seenIdsRef = useRef<Set<string>>(new Set());
  const markReadRef = useRef(markNotificationAsRead);
  useEffect(() => {
    markReadRef.current = markNotificationAsRead;
  }, [markNotificationAsRead]);

  const handleViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewableToken[] }) => {
      for (const token of viewableItems) {
        if (!token.isViewable) continue;
        const item = token.item as AppNotification | undefined;
        if (!item || item.isRead || seenIdsRef.current.has(item.id)) continue;
        seenIdsRef.current.add(item.id);
        markReadRef.current(item.id);
      }
    },
    [],
  );

  const filteredNotifications = useMemo(
    () => filterNotificationsByCategory(notifications, selectedCategory),
    [notifications, selectedCategory],
  );

  const readCount = Math.max(0, notifications.length - unreadNotificationCount);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of notifications) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, [notifications]);

  const handleOpenNotification = useCallback(
    (item: AppNotification) => {
      if (!item.isRead && !seenIdsRef.current.has(item.id)) {
        seenIdsRef.current.add(item.id);
        markNotificationAsRead(item.id);
      }
      if (item.actionRoute) {
        const safeRoute = resolveSafeNotificationRoute(item.actionRoute);
        router.push(safeRoute as never);
      }
    },
    [markNotificationAsRead, router],
  );

  const handleClearAll = useCallback(() => {
    if (notifications.length === 0) return;
    if (Platform.OS === "web") {
      const ok =
        typeof window !== "undefined" && typeof window.confirm === "function"
          ? window.confirm("Clear all notifications from your Notification Center?")
          : true;
      if (ok) clearNotifications();
      return;
    }
    Alert.alert(
      "Clear All Notifications",
      "Delete all notifications from your Notification Center?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear All",
          style: "destructive",
          onPress: () => clearNotifications(),
        },
      ],
    );
  }, [clearNotifications, notifications.length]);

  const listHeader = useMemo(
    () => (
      <View style={styles.headerBlock}>
        {/* Summary Bar */}
        <View
          style={[
            styles.summaryBar,
            {
              backgroundColor: p.card,
              borderColor: cardBorderColor,
            },
          ]}
        >
          {[
            { label: "Total", value: notifications.length, color: p.text },
            { label: "Unread", value: unreadNotificationCount, color: p.primary },
            { label: "Read", value: readCount, color: p.textSecondary },
          ].map((stat, idx) => (
            <View
              key={stat.label}
              style={[
                styles.summaryCell,
                idx > 0 && {
                  borderLeftWidth: 1,
                  borderLeftColor: cardBorderColor,
                },
              ]}
            >
              <Text style={[styles.summaryValue, { color: stat.color }]}>
                {stat.value}
              </Text>
              <Text style={[styles.summaryLabel, { color: p.textMuted }]}>
                {stat.label}
              </Text>
            </View>
          ))}
        </View>

        {/* Actions */}
        <View style={styles.bulkActions}>
          <Pressable
            accessibilityRole="button"
            disabled={unreadNotificationCount === 0}
            onPress={markAllNotificationsAsRead}
            style={({ pressed }) => [
              styles.bulkBtn,
              {
                backgroundColor: p.card,
                borderColor:
                  unreadNotificationCount > 0 && p.mode === "light"
                    ? "#C7D8BA"
                    : cardBorderColor,
                opacity: unreadNotificationCount === 0 ? 0.48 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons
              name="checkmark-done-outline"
              size={16}
              color={unreadNotificationCount > 0 ? p.primary : p.textMuted}
            />
            <Text
              style={[
                styles.bulkBtnText,
                {
                  color:
                    unreadNotificationCount > 0 ? p.primary : p.textMuted,
                },
              ]}
            >
              Mark All as Read
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={notifications.length === 0}
            onPress={handleClearAll}
            style={({ pressed }) => [
              styles.bulkBtn,
              {
                backgroundColor: p.card,
                borderColor: cardBorderColor,
                opacity: notifications.length === 0 ? 0.48 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons
              name="trash-outline"
              size={16}
              color={notifications.length > 0 ? p.danger : p.textMuted}
            />
            <Text
              style={[
                styles.bulkBtnText,
                { color: notifications.length > 0 ? p.danger : p.textMuted },
              ]}
            >
              Clear All
            </Text>
          </Pressable>
        </View>

        {/* Filter Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterScroll}
          contentContainerStyle={styles.filterStrip}
        >
          <Chip
            label={`All (${notifications.length})`}
            selected={selectedCategory === "all"}
            onPress={() => setSelectedCategory("all")}
          />
          {NOTIFICATION_CATEGORIES.map((cat) => {
            const count = categoryCounts.get(cat.key) ?? 0;
            return (
              <Chip
                key={cat.key}
                label={count > 0 ? `${cat.label} (${count})` : cat.label}
                selected={selectedCategory === cat.key}
                onPress={() => setSelectedCategory(cat.key)}
              />
            );
          })}
        </ScrollView>
      </View>
    ),
    [
      p,
      cardBorderColor,
      notifications.length,
      unreadNotificationCount,
      readCount,
      markAllNotificationsAsRead,
      handleClearAll,
      selectedCategory,
      categoryCounts,
    ],
  );

  const renderItem = useCallback(
    ({ item }: { item: AppNotification }) => {
      const iconName = getNotificationCategoryIcon(
        item.category,
      ) as keyof typeof Ionicons.glyphMap;
      const isHigh = item.priority === "high";
      const iconColor = isHigh
        ? p.danger
        : !item.isRead
          ? p.primary
          : p.textMuted;
      const iconBg = isHigh
        ? p.dangerSoft
        : !item.isRead
          ? p.primarySoft
          : p.cardMuted;

      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => handleOpenNotification(item)}
          style={({ pressed }) => [
            styles.card,
            {
              backgroundColor: pressed ? p.cardMuted : p.card,
              borderColor: cardBorderColor,
            },
          ]}
        >
          <View style={[styles.iconWrap, { backgroundColor: iconBg }]}>
            <Ionicons name={iconName} size={17} color={iconColor} />
          </View>

          <View style={styles.rowBody}>
            <View style={styles.titleRow}>
              <Text
                style={[
                  styles.itemTitle,
                  { color: item.isRead ? p.textSecondary : p.text },
                  !item.isRead && styles.unreadTitle,
                ]}
                numberOfLines={1}
              >
                {item.title}
              </Text>
              {!item.isRead ? (
                <View
                  style={[styles.unreadDot, { backgroundColor: p.primary }]}
                />
              ) : null}
            </View>

            <Text
              style={[styles.itemMessage, { color: p.textSecondary }]}
              numberOfLines={2}
            >
              {item.message}
            </Text>

            <View style={styles.metaRow}>
              <Text style={[styles.metaText, { color: p.textMuted }]}>
                {getNotificationCategoryLabel(item.category)} •{" "}
                {formatNotificationTime(item.timestamp)}
              </Text>
              {item.actionRoute ? (
                <Text style={[styles.openHint, { color: p.primary }]}>
                  Open
                </Text>
              ) : null}
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete notification ${item.title}`}
            onPress={(e) => {
              e.stopPropagation?.();
              deleteNotification(item.id);
            }}
            hitSlop={10}
            style={styles.deleteBtn}
          >
            <Ionicons name="trash-outline" size={16} color={p.textMuted} />
          </Pressable>
        </Pressable>
      );
    },
    [p, cardBorderColor, handleOpenNotification, deleteNotification],
  );

  const renderSeparator = useCallback(() => <View style={styles.cardSeparator} />, []);

  return (
    <FlatList
      data={filteredNotifications}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      ItemSeparatorComponent={renderSeparator}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="notifications-off-outline"
            title={
              selectedCategory === "all"
                ? "No Notifications Yet"
                : `No ${getNotificationCategoryLabel(selectedCategory)} Notifications`
            }
            message={
              selectedCategory === "all"
                ? "Updates for your classes, practicals, attendance targets, and sync activity will appear here."
                : "Switch to All or another category to view earlier updates."
            }
            actionTitle={selectedCategory !== "all" ? "Show All" : undefined}
            onAction={
              selectedCategory !== "all"
                ? () => setSelectedCategory("all")
                : undefined
            }
          />
        </View>
      }
      viewabilityConfig={NOTIFICATION_VIEWABILITY_CONFIG}
      onViewableItemsChanged={handleViewableItemsChanged}
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={[
        styles.listContent,
        { paddingBottom: Math.max(24, insets.bottom + 16) },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    flexGrow: 1,
  },
  headerBlock: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
    gap: SPACING.md,
  },
  summaryBar: {
    flexDirection: "row",
    borderRadius: RADII.card,
    borderWidth: 1,
    paddingVertical: 12,
  },
  summaryCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
    gap: 2,
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: "700",
  },
  summaryLabel: {
    ...TYPOGRAPHY.badge,
    fontWeight: "600",
  },
  bulkActions: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  bulkBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: RADII.button,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  bulkBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  filterScroll: {
    marginHorizontal: -SPACING.lg,
  },
  filterStrip: {
    paddingHorizontal: SPACING.lg,
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  cardSeparator: {
    height: SPACING.sm,
  },
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.md,
    marginHorizontal: SPACING.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: RADII.card,
    borderWidth: 1,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
    flexShrink: 0,
  },
  rowBody: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: "600",
    flex: 1,
  },
  unreadTitle: {
    fontWeight: "700",
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    flexShrink: 0,
  },
  itemMessage: {
    ...TYPOGRAPHY.body,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
    marginTop: 2,
  },
  metaText: {
    ...TYPOGRAPHY.caption,
    fontSize: 11,
  },
  openHint: {
    fontSize: 11,
    fontWeight: "700",
  },
  deleteBtn: {
    padding: 4,
    marginTop: 2,
    flexShrink: 0,
  },
  emptyWrap: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
  },
});
