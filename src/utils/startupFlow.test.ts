import { describe, expect, it } from "vitest";

import { getStartupRedirect } from "./startupFlow";

describe("startup navigation", () => {
  it("waits for Firebase and local state restoration", () => {
    expect(getStartupRedirect({
      isHydrated: false,
      isAuthenticated: true,
      isProfileResolved: false,
      onboardingCompleted: false,
      currentSegment: "(tabs)",
    })).toBeNull();
  });

  it("sends a first-time signed-out user to the welcome screen", () => {
    expect(getStartupRedirect({
      isHydrated: true,
      isAuthenticated: false,
      isProfileResolved: true,
      onboardingCompleted: false,
      currentSegment: "(tabs)",
    })).toBe("/onboarding");
  });

  it("keeps a restored authenticated user's completed account on the dashboard", () => {
    expect(getStartupRedirect({
      isHydrated: true,
      isAuthenticated: true,
      isProfileResolved: true,
      onboardingCompleted: true,
      currentSegment: "(tabs)",
    })).toBeNull();
  });

  it("opens setup for a verified account with no completed profile", () => {
    expect(getStartupRedirect({
      isHydrated: true,
      isAuthenticated: true,
      isProfileResolved: true,
      onboardingCompleted: false,
      currentSegment: "(tabs)",
    })).toBe("/onboarding?step=profile");
  });

  it("does not send an unchecked cloud account into onboarding", () => {
    expect(getStartupRedirect({
      isHydrated: true,
      isAuthenticated: true,
      isProfileResolved: false,
      onboardingCompleted: false,
      currentSegment: "(tabs)",
    })).toBeNull();
  });

  it("returns a logged-out incomplete local profile to welcome", () => {
    expect(getStartupRedirect({
      isHydrated: true,
      isAuthenticated: false,
      isProfileResolved: true,
      onboardingCompleted: false,
      currentSegment: "(tabs)",
    })).toBe("/onboarding");
  });

  it("returns completed setup to the dashboard", () => {
    expect(getStartupRedirect({
      isHydrated: true,
      isAuthenticated: true,
      isProfileResolved: true,
      onboardingCompleted: true,
      currentSegment: "onboarding",
    })).toBe("/");
  });
});
