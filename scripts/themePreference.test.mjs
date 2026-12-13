import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeThemePreference } from "../src/utils/themePreference.ts";

describe("theme preference defaults", () => {
  it("keeps an explicitly selected dark theme", () => {
    assert.equal(normalizeThemePreference("dark"), "dark");
  });

  it("keeps an explicitly selected light theme", () => {
    assert.equal(normalizeThemePreference("light"), "light");
  });

  it("defaults missing and invalid legacy values to Light", () => {
    assert.equal(normalizeThemePreference(null), "light");
    assert.equal(normalizeThemePreference(undefined), "light");
    assert.equal(normalizeThemePreference("system"), "light");
  });
});
