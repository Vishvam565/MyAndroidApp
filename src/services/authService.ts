import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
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
    throw new Error('Cloud sign-in is not configured in this build.');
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
    throw new Error('Cloud sign-in is not configured in this build.');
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
    throw new Error('Cloud sign-in is not configured in this build.');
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

export async function reauthenticateCurrentUser(password: string): Promise<AuthUserSummary> {
  const auth = getFirebaseAuth();
  const user = auth?.currentUser;
  if (!auth || !user || !user.email) {
    throw new Error('Sign in with an email and password account to verify deletion.');
  }
  if (!password) {
    throw new Error('Please enter your current password to confirm account deletion.');
  }
  try {
    const credential = EmailAuthProvider.credential(user.email, password);
    const refreshed = await reauthenticateWithCredential(user, credential);
    return { uid: refreshed.user.uid, email: refreshed.user.email };
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function deleteCurrentAuthUser(): Promise<void> {
  const auth = getFirebaseAuth();
  const user = auth?.currentUser;
  if (!auth || !user) return;
  try {
    await deleteUser(user);
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}
