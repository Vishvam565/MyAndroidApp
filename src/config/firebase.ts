import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import * as FirebaseAuthModule from 'firebase/auth';
import type { Auth, Persistence } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { Platform } from 'react-native';

type ReactNativePersistenceFactory = (storage: typeof AsyncStorage) => Persistence;

function readEnv(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

// Single source of truth for Firebase options (identical across Expo Go and EAS APKs).
export const firebaseConfig: FirebaseOptions = {
  apiKey: readEnv(process.env.EXPO_PUBLIC_FIREBASE_API_KEY),
  authDomain: readEnv(process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN),
  projectId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID),
  storageBucket: readEnv(process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID),
  appId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_APP_ID),
  measurementId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID) || undefined,
};

export function isFirebaseConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured()) return null;
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseApp();
  if (!app) return null;

  if (Platform.OS === 'web') {
    cachedAuth = FirebaseAuthModule.getAuth(app);
    return cachedAuth;
  }

  // Metro resolves @firebase/auth's "react-native" export condition at runtime,
  // exposing getReactNativePersistence for AsyncStorage session persistence.
  const rnPersistenceFactory = (
    FirebaseAuthModule as unknown as {
      getReactNativePersistence?: ReactNativePersistenceFactory;
    }
  ).getReactNativePersistence;

  if (typeof rnPersistenceFactory !== 'function') {
    console.warn('React Native Auth persistence factory is unavailable; falling back to default Auth.');
    cachedAuth = FirebaseAuthModule.getAuth(app);
    return cachedAuth;
  }

  try {
    cachedAuth = FirebaseAuthModule.initializeAuth(app, {
      persistence: rnPersistenceFactory(AsyncStorage),
    });
    return cachedAuth;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code.includes('already-initialized')) {
      cachedAuth = FirebaseAuthModule.getAuth(app);
      return cachedAuth;
    }
    throw err;
  }
}

export function getFirebaseFirestore(): Firestore | null {
  if (cachedDb) return cachedDb;
  const app = getFirebaseApp();
  if (!app) return null;

  if (Platform.OS === 'web') {
    cachedDb = getFirestore(app);
    return cachedDb;
  }

  // Long-polling auto-detection prevents hung Firestore streams on Android Expo Go networks.
  try {
    cachedDb = initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    cachedDb = getFirestore(app);
  }
  return cachedDb;
}

/**
 * Web-only Analytics initializer. Native Android/iOS builds skip firebase/analytics
 * because it relies on browser DOM/cookie APIs unsupported in React Native.
 */
export async function initWebAnalyticsSafely(): Promise<void> {
  if (Platform.OS !== 'web') return;
  const app = getFirebaseApp();
  if (!app || !firebaseConfig.measurementId) return;

  try {
    const analytics = await import('firebase/analytics');
    if (await analytics.isSupported()) {
      analytics.getAnalytics(app);
    }
  } catch {
    // Analytics is optional and must never block offline or core attendance flows.
  }
}
