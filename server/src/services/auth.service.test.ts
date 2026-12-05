import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { testDb } from "../test/db.js";
import { AuthService } from "./auth.service.js";

const svc = new AuthService(testDb);

const base = () => ({
  username: "alice",
  email: "alice@example.com",
  password: "pw123456",
  kingdomName: "Wonderland",
  faction: "orc" as const,
});

describe("AuthService", () => {
  describe("register", () => {
    it("creates a player + kingdom and stores a hashed password", async () => {
      const { player, kingdom } = await svc.register(base());

      expect(kingdom.playerId).toBe(player.id);
      expect(player.passwordHash).not.toBe("pw123456");
      expect(await bcrypt.compare("pw123456", player.passwordHash)).toBe(true);
    });

    it("rejects a duplicate email", async () => {
      await svc.register(base());
      await expect(
        svc.register({ ...base(), username: "bob", kingdomName: "Other" }),
      ).rejects.toThrow("EMAIL_TAKEN");
    });

    it("rejects a duplicate username", async () => {
      await svc.register(base());
      await expect(
        svc.register({
          ...base(),
          email: "b@example.com",
          kingdomName: "Other",
        }),
      ).rejects.toThrow("USERNAME_TAKEN");
    });

    it("rejects a duplicate kingdom name", async () => {
      await svc.register(base());
      await expect(
        svc.register({ ...base(), username: "bob", email: "b@example.com" }),
      ).rejects.toThrow("KINGDOM_NAME_TAKEN");
    });
  });

  describe("login", () => {
    it("returns the player for correct credentials", async () => {
      await svc.register(base());
      const player = await svc.login({
        email: "alice@example.com",
        password: "pw123456",
      });
      expect(player.username).toBe("alice");
    });

    it("rejects a wrong password", async () => {
      await svc.register(base());
      await expect(
        svc.login({ email: "alice@example.com", password: "nope" }),
      ).rejects.toThrow("INVALID_CREDENTIALS");
    });

    it("rejects an unknown email", async () => {
      await expect(
        svc.login({ email: "ghost@example.com", password: "x" }),
      ).rejects.toThrow("INVALID_CREDENTIALS");
    });
  });
});
