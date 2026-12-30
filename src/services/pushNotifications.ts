import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as Updates from 'expo-updates';
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { Platform } from 'react-native';

import { getFirebaseAuth, getFirebaseFirestore } from '@/config/firebase';
import { getInstallDeviceId } from '@/services/localDb';

export const UPDATE_NOTIFICATION_CHANNEL_ID = 'attendanceos-updates';

let notificationHandlerConfigured = false;

export function configureReleaseNotificationHandler(): void {
  if (notificationHandlerConfigured || Platform.OS === 'web') return;
  notificationHandlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function ensureAndroidUpdateChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(UPDATE_NOTIFICATION_CHANNEL_ID, {
    name: 'App Updates',
    importance: AndroidImportance.DEFAULT,
    description: 'Notifications when a new AttendanceOS update is available.',
  });
}

export async function registerForReleasePushNotifications(params: {
  userId: string;
  enabledByPreference: boolean;
}): Promise<{
  status: 'registered' | 'disabled' | 'denied' | 'unavailable';
  token: string | null;
}> {
  if (Platform.OS === 'web') {
    return { status: 'unavailable', token: null };
  }

  configureReleaseNotificationHandler();

  if (!params.enabledByPreference) {
    await unregisterDevicePushToken(params.userId);
    return { status: 'disabled', token: null };
  }

  const db = getFirebaseFirestore();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== params.userId) {
    return { status: 'unavailable', token: null };
  }

  try {
    await ensureAndroidUpdateChannel();

    const existingPerm = await Notifications.getPermissionsAsync();
    let finalStatus = existingPerm.status;
    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (finalStatus !== 'granted') {
      return { status: 'denied', token: null };
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    if (!projectId) {
      return { status: 'unavailable', token: null };
    }

    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
    const expoPushToken = tokenRes.data;
    if (!expoPushToken) {
      return { status: 'unavailable', token: null };
    }

    const deviceId = await getInstallDeviceId();
    const deviceRef = doc(db, 'users', params.userId, 'devices', deviceId);
    const existingSnap = await getDoc(deviceRef);
    const nowISO = new Date().toISOString();
    const existingCreatedAt =
      existingSnap.exists() && typeof existingSnap.data()?.createdAt === 'string'
        ? (existingSnap.data().createdAt as string)
        : nowISO;

    await setDoc(deviceRef, {
      deviceId,
      ownerUid: params.userId,
      expoPushToken,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: Constants.expoConfig?.version ?? '1.0.0',
      runtimeVersion: Updates.runtimeVersion || 'expo-go',
      channel: Updates.channel || 'production',
      enabled: true,
      createdAt: existingCreatedAt,
      updatedAt: nowISO,
    });

    return { status: 'registered', token: expoPushToken };
  } catch (err) {
    console.warn('[PushNotifications] Registration skipped:', err);
    return { status: 'unavailable', token: null };
  }
}

export async function unregisterDevicePushToken(userId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const db = getFirebaseFirestore();
  const auth = getFirebaseAuth();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== userId) return;

  try {
    const deviceId = await getInstallDeviceId();
    await deleteDoc(doc(db, 'users', userId, 'devices', deviceId));
  } catch (err) {
    console.warn('[PushNotifications] Unregister skipped:', err);
  }
}

export function subscribeToReleaseNotificationTaps(
  onOpenUpdate: (releaseId?: string) => void,
): () => void {
  if (Platform.OS === 'web') return () => {};

  const handleData = (data: Record<string, unknown> | undefined) => {
    if (data?.type === 'ota-update') {
      const releaseId =
        typeof data.releaseId === 'string' ? data.releaseId : undefined;
      onOpenUpdate(releaseId);
    }
  };

  void Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response?.notification?.request?.content?.data) {
        handleData(
          response.notification.request.content.data as Record<string, unknown>,
        );
      }
    })
    .catch(() => {});

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    handleData(
      response.notification.request.content.data as Record<string, unknown>,
    );
  });

  return () => {
    sub.remove();
  };
}
