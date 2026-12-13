export type StartupRoute = "/" | "/onboarding" | "/onboarding?step=profile";

interface StartupFlowState {
  isHydrated: boolean;
  isAuthenticated: boolean;
  isProfileResolved: boolean;
  onboardingCompleted: boolean;
  currentSegment?: string;
}

/** Return the one startup redirect needed after Firebase and local state restore. */
export function getStartupRedirect({
  isHydrated,
  isAuthenticated,
  isProfileResolved,
  onboardingCompleted,
  currentSegment,
}: StartupFlowState): StartupRoute | null {
  if (!isHydrated) return null;
  if (isAuthenticated && !onboardingCompleted && !isProfileResolved) return null;

  const onOnboarding = currentSegment === "onboarding";
  const onAuthScreen = currentSegment === "auth";

  if (!onboardingCompleted && !onOnboarding && !onAuthScreen) {
    return isAuthenticated ? "/onboarding?step=profile" : "/onboarding";
  }
  if (onboardingCompleted && onOnboarding) return "/";
  return null;
}
