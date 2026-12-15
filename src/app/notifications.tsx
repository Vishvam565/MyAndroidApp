import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  Badge,
  Card,
  Chip,
  EmptyState,
} from "@/components/attend/UiPrimitives";
import { useAppPalette } from "@/constants/palette";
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
  const router = useRouter();
  const { notifications, unreadNotificationCount } = useAttendanceNotifications();
  const {
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification,
    clearNotifications,
  } = useAttendanceActions();

  const [selectedCategory, setSelectedCategory] =
    useState<NotificationFilterCategory>("all");

  const filteredNotifications = useMemo(
    () => filterNotificationsByCategory(notifications, selectedCategory),
    [notifications, selectedCategory],
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of notifications) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, [notifications]);

  const handleOpenNotification = (item: AppNotification) => {
    markNotificationAsRead(item.id);
    if (item.actionRoute) {
      const safeRoute = resolveSafeNotificationRoute(item.actionRoute);
      router.push(safeRoute as never);
    }
  };

  const handleClearAll = () => {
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
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.background }}
      contentContainerStyle={styles.container}
    >
      {/* Summary and Bulk Actions */}
      <Card style={styles.summaryCard}>
        <View style={styles.summaryTop}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.summaryTitle, { color: p.text }]}>
              Notification Center
            </Text>
            <Text style={[styles.summarySub, { color: p.textSecondary }]}>
              {unreadNotificationCount > 0
                ? `${unreadNotificationCount} unread • ${notifications.length} total`
                : `${notifications.length} notification${notifications.length === 1 ? "" : "s"} • All caught up`}
            </Text>
          </View>
          {unreadNotificationCount > 0 ? (
            <Badge label={`${unreadNotificationCount} Unread`} tone="primary" />
          ) : (
            <Badge label="All Read" tone="success" />
          )}
        </View>

        <View style={styles.bulkActions}>
          <Pressable
            accessibilityRole="button"
            disabled={unreadNotificationCount === 0}
            onPress={markAllNotificationsAsRead}
            style={[
              styles.bulkBtn,
              {
                backgroundColor:
                  unreadNotificationCount > 0 ? p.primarySoft : p.cardMuted,
                borderColor: p.border,
                opacity: unreadNotificationCount === 0 ? 0.55 : 1,
              },
            ]}
          >
            <Ionicons
              name="checkmark-done-outline"
              size={15}
              color={
                unreadNotificationCount > 0 ? p.primary : p.textMuted
              }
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
            style={[
              styles.bulkBtn,
              {
                backgroundColor:
                  notifications.length > 0 ? p.dangerSoft : p.cardMuted,
                borderColor: p.border,
                opacity: notifications.length === 0 ? 0.55 : 1,
              },
            ]}
          >
            <Ionicons
              name="trash-outline"
              size={15}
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
      </Card>

      {/* Category Filter Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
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

      {/* Notifications List */}
      {filteredNotifications.length === 0 ? (
        <EmptyState
          icon="notifications-off-outline"
          title={
            selectedCategory === "all"
              ? "No Notifications Yet"
              : `No ${getNotificationCategoryLabel(selectedCategory)} Notifications`
          }
          message={
            selectedCategory === "all"
              ? "Important updates for your classes, practicals, attendance targets, and sync activity will appear here."
              : "Switch to All or another category to inspect earlier updates."
          }
          actionTitle={selectedCategory !== "all" ? "Show All" : undefined}
          onAction={
            selectedCategory !== "all"
              ? () => setSelectedCategory("all")
              : undefined
          }
        />
      ) : (
        <View style={styles.list}>
          {filteredNotifications.map((item) => {
            const iconName = getNotificationCategoryIcon(
              item.category,
            ) as keyof typeof Ionicons.glyphMap;
            const tone =
              item.priority === "high"
                ? "danger"
                : item.category === "practical" || item.category === "attendance"
                  ? "primary"
                  : item.category === "sync"
                    ? "success"
                    : "neutral";

            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => handleOpenNotification(item)}
              >
                <Card
                  style={[
                    styles.itemCard,
                    !item.isRead && {
                      borderColor: p.primary,
                      backgroundColor:
                        p.mode === "dark" ? p.card : p.card,
                    },
                  ]}
                >
                  <View style={styles.itemRow}>
                    <View
                      style={[
                        styles.iconWrap,
                        {
                          backgroundColor:
                            item.priority === "high"
                              ? p.dangerSoft
                              : !item.isRead
                                ? p.primarySoft
                                : p.cardMuted,
                        },
                      ]}
                    >
                      <Ionicons
                        name={iconName}
                        size={18}
                        color={
                          item.priority === "high"
                            ? p.danger
                            : !item.isRead
                              ? p.primary
                              : p.textSecondary
                        }
                      />
                    </View>

                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.titleRow}>
                        <Text
                          style={[
                            styles.itemTitle,
                            { color: p.text },
                            !item.isRead && styles.unreadTitle,
                          ]}
                          numberOfLines={2}
                        >
                          {item.title}
                        </Text>
                        {!item.isRead ? (
                          <View
                            style={[
                              styles.unreadDot,
                              { backgroundColor: p.primary },
                            ]}
                          />
                        ) : null}
                      </View>

                      <Text style={[styles.itemMessage, { color: p.textSecondary }]}>
                        {item.message}
                      </Text>

                      <View style={styles.metaRow}>
                        <Badge
                          label={getNotificationCategoryLabel(item.category)}
                          tone={tone}
                        />
                        <Text style={[styles.timeText, { color: p.textMuted }]}>
                          {formatNotificationTime(item.timestamp)}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.itemFooter,
                      { borderTopColor: p.border },
                    ]}
                  >
                    <View style={styles.footerLeft}>
                      {!item.isRead ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => markNotificationAsRead(item.id)}
                          hitSlop={8}
                          style={styles.inlineAction}
                        >
                          <Ionicons
                            name="checkmark-circle-outline"
                            size={15}
                            color={p.primary}
                          />
                          <Text style={[styles.inlineActionText, { color: p.primary }]}>
                            Mark Read
                          </Text>
                        </Pressable>
                      ) : (
                        <Text style={[styles.readHint, { color: p.textMuted }]}>
                          Read
                        </Text>
                      )}
                      {item.actionRoute ? (
                        <View style={styles.inlineAction}>
                          <Ionicons
                            name="open-outline"
                            size={14}
                            color={p.textSecondary}
                          />
                          <Text
                            style={[
                              styles.inlineActionText,
                              { color: p.textSecondary },
                            ]}
                          >
                            Open
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete notification ${item.title}`}
                      onPress={() => deleteNotification(item.id)}
                      hitSlop={10}
                      style={styles.inlineAction}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={15}
                        color={p.danger}
                      />
                      <Text style={[styles.inlineActionText, { color: p.danger }]}>
                        Delete
                      </Text>
                    </Pressable>
                  </View>
                </Card>
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 44 },
  summaryCard: { gap: 12 },
  summaryTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  summaryTitle: { fontSize: 17, fontWeight: "800" },
  summarySub: { fontSize: 12, fontWeight: "600" },
  bulkActions: { flexDirection: "row", gap: 8 },
  bulkBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  bulkBtnText: { fontSize: 13, fontWeight: "700" },
  filterStrip: { gap: 8, paddingVertical: 2 },
  list: { gap: 10 },
  itemCard: { gap: 10, padding: 14 },
  itemRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  itemTitle: { fontSize: 15, fontWeight: "700", flex: 1 },
  unreadTitle: { fontWeight: "800" },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  itemMessage: { fontSize: 13, lineHeight: 18 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
    marginTop: 2,
  },
  timeText: { fontSize: 11, fontWeight: "600" },
  itemFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    paddingTop: 8,
  },
  footerLeft: { flexDirection: "row", alignItems: "center", gap: 14 },
  inlineAction: { flexDirection: "row", alignItems: "center", gap: 4 },
  inlineActionText: { fontSize: 12, fontWeight: "700" },
  readHint: { fontSize: 12, fontWeight: "600" },
});
