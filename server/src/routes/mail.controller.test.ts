import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MailService } from "../services/mail.service.js";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom, testDb } from "../test/db.js";
import mailRoutes from "./mail.controller.js";

let app: FastifyInstance;
const mailSvc = new MailService(testDb);

beforeAll(async () => {
  app = await buildTestApp([{ plugin: mailRoutes, prefix: "/mail" }]);
});

afterAll(async () => {
  await app.close();
});

describe("mail.controller", () => {
  let kingdomId: string;
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    kingdomId = k.id;
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/mail" });
    expect(res.statusCode).toBe(401);
  });

  it("returns the caller's mail", async () => {
    await mailSvc.sendMail({ recipientKingdomId: kingdomId, title: "hi" });
    const res = await app.inject({
      method: "GET",
      url: "/mail",
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().mail).toHaveLength(1);
  });

  it("never returns another kingdom's mail", async () => {
    const other = await createKingdom();
    await mailSvc.sendMail({ recipientKingdomId: other.id, title: "secret" });
    const res = await app.inject({
      method: "GET",
      url: "/mail",
      headers: auth,
    });
    expect(res.json().mail).toHaveLength(0);
  });

  it("400 on an invalid read body", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/mail/read",
      headers: auth,
      payload: { mailIds: "nope" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("409 when deleting favorited mail", async () => {
    const m = (await mailSvc.sendMail({ recipientKingdomId: kingdomId }))!;
    await mailSvc.setFavorite(kingdomId, m.id, true);
    const res = await app.inject({
      method: "DELETE",
      url: `/mail/${m.id}`,
      headers: auth,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("FAVORITED");
  });

  it("deletes plain mail", async () => {
    const m = (await mailSvc.sendMail({ recipientKingdomId: kingdomId }))!;
    const res = await app.inject({
      method: "DELETE",
      url: `/mail/${m.id}`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().deleted).toBe(1);
  });

  it("400 on a non-uuid mail id", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/mail/not-a-uuid",
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
  });
});
