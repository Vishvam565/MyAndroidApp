const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthCredentials(
  email: string,
  password: string,
  options: { requirePassword?: boolean; confirmPassword?: string } = {},
): string | null {
  const cleanEmail = email.trim();
  if (!cleanEmail) {
    return 'Please enter your email address.';
  }
  if (!EMAIL_PATTERN.test(cleanEmail)) {
    return 'Please enter a valid email address.';
  }
  if (options.requirePassword !== false) {
    if (!password) {
      return 'Please enter your password.';
    }
    if (password.length < 6) {
      return 'Password must be at least 6 characters.';
    }
    if (options.confirmPassword !== undefined && password !== options.confirmPassword) {
      return 'Passwords do not match.';
    }
  }
  return null;
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'Please enter a valid email address.';
    case 'auth/missing-password':
      return 'Please enter your password.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Email/Password sign-in is currently unavailable for Cloud Sync. Check cloud authentication settings.';
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'Cloud authentication is not authorized for this build. Check your app configuration.';
    case 'auth/network-request-failed':
      return 'Network unavailable. Check your internet connection or continue offline.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/requires-recent-login':
      return 'For security, please re-enter your password before deleting your account.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed. Please try again.';
  }
}
