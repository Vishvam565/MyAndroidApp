import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';

import { getFirebaseAuth } from '@/config/firebase';
import {
  formatFirebaseAuthError,
  validateAuthCredentials,
} from '@/services/authValidation';

export { formatFirebaseAuthError, validateAuthCredentials };

export interface AuthUserSummary {
  uid: string;
  email: string | null;
}

function toAuthSummary(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
  };
}

export function subscribeToAuthState(
  onChange: (user: AuthUserSummary | null) => void,
): Unsubscribe {
  const auth = getFirebaseAuth();
  if (!auth) {
    onChange(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    onChange(toAuthSummary(user));
  });
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUserSummary> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Authentication is not configured in this build.');
  }
  const validationError = validateAuthCredentials(email, password);
  if (validationError) {
    throw new Error(validationError);
  }
  try {
    const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
    return { uid: credential.user.uid, email: credential.user.email };
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function signUpWithEmail(email: string, password: string): Promise<AuthUserSummary> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Authentication is not configured in this build.');
  }
  const validationError = validateAuthCredentials(email, password);
  if (validationError) {
    throw new Error(validationError);
  }
  try {
    const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    return { uid: credential.user.uid, email: credential.user.email };
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Authentication is not configured in this build.');
  }
  const validationError = validateAuthCredentials(email, '', { requirePassword: false });
  if (validationError) {
    throw new Error(validationError);
  }
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function signOutCurrentUser(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}
