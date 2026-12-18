import Constants from 'expo-constants';
import * as Network from 'expo-network';
import * as Updates from 'expo-updates';
import type { FirebaseOptions } from 'firebase/app';
import { doc, getDoc } from 'firebase/firestore';

function readEnv(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

export const FIREBASE_CONFIG: FirebaseOptions = {
  apiKey: readEnv(process.env.EXPO_PUBLIC_FIREBASE_API_KEY),
  authDomain: readEnv(process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN),
  projectId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID),
  storageBucket: readEnv(process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID),
  appId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_APP_ID),
  measurementId: readEnv(process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID) || undefined,
};

export const firebaseConfig = FIREBASE_CONFIG;

export const APP_CONFIG = {
  firebase: FIREBASE_CONFIG,
  storage: {
    stateKeyPrefix: '@attendai_cache_v2:',
    outboxKeyPrefix: '@attendai_outbox_v2:',
  },
} as const;

export function isBackendConfigured(): boolean {
  return Boolean(
    FIREBASE_CONFIG.apiKey &&
      FIREBASE_CONFIG.projectId &&
      FIREBASE_CONFIG.appId,
  );
}

export interface BackendSelfCheckReport {
  projectId: string;
  authDomain: string;
  storageBucket: string;
  firebaseConfigured: boolean;
  authInitialized: boolean;
  firestoreInitialized: boolean;
  appVersion: string;
  runtimeVersion: string;
  updateId: string;
  channel: string;
  isOnline: boolean;
  firestoreReadPing: string;
}

export async function runStartupSelfCheck(): Promise<BackendSelfCheckReport> {
  const configured = isBackendConfigured();
  const { getFirebaseAuth, getFirebaseFirestore } = await import('@/config/firebase');
  const auth = configured ? getFirebaseAuth() : null;
  const db = configured ? getFirebaseFirestore() : null;

  let isOnline = false;
  try {
    const net = await Network.getNetworkStateAsync();
    isOnline = net.isConnected !== false && net.isInternetReachable !== false;
  } catch {
    isOnline = false;
  }

  let firestoreReadPing = 'not-configured';
  if (db) {
    const uid = auth?.currentUser?.uid;
    if (!uid) {
      firestoreReadPing = 'ready-unauthenticated';
    } else {
      try {
        await getDoc(doc(db, 'users', uid, 'meta', 'profile'));
        firestoreReadPing = 'ok';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        firestoreReadPing = `error:${msg}`;
      }
    }
  }

  const report: BackendSelfCheckReport = {
    projectId: FIREBASE_CONFIG.projectId || 'missing',
    authDomain: FIREBASE_CONFIG.authDomain || 'missing',
    storageBucket: FIREBASE_CONFIG.storageBucket || 'missing',
    firebaseConfigured: configured,
    authInitialized: Boolean(auth),
    firestoreInitialized: Boolean(db),
    appVersion: Constants.expoConfig?.version ?? 'unknown',
    runtimeVersion: Updates.runtimeVersion || 'expo-go',
    updateId: Updates.updateId || 'embedded',
    channel: Updates.channel || 'dev',
    isOnline,
    firestoreReadPing,
  };

  console.info('[BackendSelfCheck]', JSON.stringify(report));
  return report;
}
