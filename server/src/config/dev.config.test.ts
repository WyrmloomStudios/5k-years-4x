import { afterEach, describe, expect, it, vi } from "vitest";
import { devCommandsEnabled } from "./dev.config.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("devCommandsEnabled", () => {
  it("is on only in development and test, or with the explicit flag", () => {
    vi.stubEnv("ENABLE_DEV_COMMANDS", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(devCommandsEnabled()).toBe(true);
    vi.stubEnv("NODE_ENV", "test");
    expect(devCommandsEnabled()).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    expect(devCommandsEnabled()).toBe(false);
    vi.stubEnv("NODE_ENV", "");
    expect(devCommandsEnabled()).toBe(false);
    vi.stubEnv("NODE_ENV", "staging");
    expect(devCommandsEnabled()).toBe(false);

    vi.stubEnv("ENABLE_DEV_COMMANDS", "true");
    expect(devCommandsEnabled()).toBe(true);
  });
});
