import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp } from "../test/app.js";
import authRoutes from "./auth.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: authRoutes, prefix: "/auth" }]);
});

afterAll(async () => {
  await app.close();
});

const reg = {
  username: "alice",
  email: "alice@example.com",
  password: "pw123456",
  kingdomName: "Wonderland",
  faction: "orc",
};

const register = (payload: object) =>
  app.inject({ method: "POST", url: "/auth/register", payload });

describe("auth.controller", () => {
  it("registers and returns a token", async () => {
    const res = await register(reg);
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.token).toBeTruthy();
    expect(body.player.username).toBe("alice");
  });

  it("400 on usernames or kingdom names carrying markup", async () => {
    expect((await register({ username: "<b>bob</b>" })).statusCode).toBe(400);
    expect((await register({ username: "bob smith" })).statusCode).toBe(400);
    expect((await register({ kingdomName: "<size=90>Big" })).statusCode).toBe(
      400,
    );
  });

  it("400 on an invalid body", async () => {
    const res = await register({ username: "ab" });
    expect(res.statusCode).toBe(400);
  });

  it("keeps the dev account email domain out of public sign-up and login", async () => {
    const signUp = await register({
      ...reg,
      username: "sneaky",
      email: "devplayer1@DEV.LOCAL",
      kingdomName: "Sneaky Realm",
    });
    expect(signUp.statusCode).toBe(400);

    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "devplayer1@dev.local", password: "devpassword123" },
    });
    expect(login.statusCode).toBe(401);
  });

  it("409 on a duplicate email", async () => {
    await register(reg);
    const res = await register({
      ...reg,
      username: "bob",
      kingdomName: "Other",
    });
    expect(res.statusCode).toBe(409);
  });

  it("logs in with correct credentials", async () => {
    await register(reg);
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: reg.email, password: reg.password },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeTruthy();
  });

  it("401 on a wrong password", async () => {
    await register(reg);
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: reg.email, password: "wrong" },
    });
    expect(res.statusCode).toBe(401);
  });
});
