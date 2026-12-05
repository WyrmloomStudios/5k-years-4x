import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import allianceRoutes from "./alliance.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: allianceRoutes, prefix: "/alliances" }]);
});

afterAll(async () => {
  await app.close();
});

const validPayload = {
  name: "Iron Wolves",
  tag: "IRON",
  description: "Nightly rallies, EU timezone.",
  language: "EN-US",
  joinType: "application",
};

function create(auth: Record<string, string>, overrides: object = {}) {
  return app.inject({
    method: "POST",
    url: "/alliances",
    headers: auth,
    payload: { ...validPayload, ...overrides },
  });
}

describe("alliance.controller", () => {
  let auth: Record<string, string>;
  let playerId: string;

  beforeEach(async () => {
    const kingdom = await createKingdom();
    playerId = kingdom.playerId;
    auth = authHeader(app, kingdom.playerId, kingdom.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/alliances",
      payload: validPayload,
    });
    expect(res.statusCode).toBe(401);
  });

  it("creates an alliance and makes the caller its leader", async () => {
    const res = await create(auth);
    expect(res.statusCode).toBe(201);

    const alliance = res.json().alliance;
    expect(alliance.name).toBe("Iron Wolves");
    expect(alliance.tag).toBe("IRON");
    expect(alliance.leaderPlayerId).toBe(playerId);
    expect(alliance.memberCount).toBe(1);
  });

  it("upper-cases the tag", async () => {
    const res = await create(auth, { tag: "wolf" });
    expect(res.json().alliance.tag).toBe("WOLF");
  });

  it("400 on a too-short name", async () => {
    const res = await create(auth, { name: "ab" });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an unknown join type", async () => {
    const res = await create(auth, { joinType: "whenever" });
    expect(res.statusCode).toBe(400);
  });

  it("409 when the caller already leads an alliance", async () => {
    await create(auth);

    const res = await create(auth, { name: "Second Try", tag: "TWO" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("ALREADY_IN_ALLIANCE");
  });

  it("409 on a taken tag, case-insensitively", async () => {
    await create(auth);

    const other = await createKingdom();
    const res = await create(authHeader(app, other.playerId, other.id), {
      name: "Different Name",
      tag: "iron",
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("TAG_TAKEN");
  });

  it("409 on a taken name, case-insensitively", async () => {
    await create(auth);

    const other = await createKingdom();
    const res = await create(authHeader(app, other.playerId, other.id), {
      name: "iron wolves",
      tag: "WOLF",
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("NAME_TAKEN");
  });

  it("GET /mine returns null before joining and the alliance after", async () => {
    const before = await app.inject({
      method: "GET",
      url: "/alliances/mine",
      headers: auth,
    });
    expect(before.json().alliance).toBeNull();

    await create(auth);

    const after = await app.inject({
      method: "GET",
      url: "/alliances/mine",
      headers: auth,
    });
    expect(after.json().alliance.tag).toBe("IRON");
    expect(after.json().alliance.memberCount).toBe(1);
  });
});

describe("alliance.controller core loop", () => {
  async function member() {
    const kingdom = await createKingdom();
    return {
      playerId: kingdom.playerId,
      auth: authHeader(app, kingdom.playerId, kingdom.id),
    };
  }

  it("applies, lists and accepts an application, then promotes and disbands", async () => {
    const leader = await member();
    const applicant = await member();
    const created = await create(leader.auth);
    const allianceId = created.json().alliance.id as string;

    const applied = await app.inject({
      method: "POST",
      url: `/alliances/${allianceId}/applications`,
      headers: applicant.auth,
      payload: { message: "let me in" },
    });
    expect(applied.statusCode).toBe(201);

    const forbidden = await app.inject({
      method: "GET",
      url: "/alliances/requests",
      headers: applicant.auth,
    });
    expect(forbidden.statusCode).toBe(403);

    const requests = await app.inject({
      method: "GET",
      url: "/alliances/requests?kind=application",
      headers: leader.auth,
    });
    expect(requests.statusCode).toBe(200);
    const [request] = requests.json().requests;
    expect(request.playerId).toBe(applicant.playerId);
    expect(request.message).toBe("let me in");

    const accepted = await app.inject({
      method: "POST",
      url: `/alliances/requests/${request.id}/respond`,
      headers: leader.auth,
      payload: { accept: true },
    });
    expect(accepted.statusCode).toBe(200);

    const roster = await app.inject({
      method: "GET",
      url: `/alliances/${allianceId}/members`,
      headers: applicant.auth,
    });
    expect(roster.statusCode).toBe(200);
    expect(roster.json().members).toHaveLength(2);

    const promoted = await app.inject({
      method: "PATCH",
      url: `/alliances/members/${applicant.playerId}/rank`,
      headers: leader.auth,
      payload: { rank: "marshal" },
    });
    expect(promoted.statusCode).toBe(200);
    expect(promoted.json().member.rank).toBe("marshal");

    const notLeader = await app.inject({
      method: "DELETE",
      url: "/alliances/mine",
      headers: applicant.auth,
    });
    expect(notLeader.statusCode).toBe(403);

    const disbanded = await app.inject({
      method: "DELETE",
      url: "/alliances/mine",
      headers: leader.auth,
    });
    expect(disbanded.statusCode).toBe(200);
    expect(disbanded.json().disbanded.memberPlayerIds).toHaveLength(2);

    const mine = await app.inject({
      method: "GET",
      url: "/alliances/mine",
      headers: applicant.auth,
    });
    expect(mine.json().alliance).toBeNull();
  });

  it("lists alliances and keeps rosters to members only", async () => {
    const leader = await member();
    const outsider = await member();
    const created = await create(leader.auth, { joinType: "open" });
    const allianceId = created.json().alliance.id as string;

    const list = await app.inject({
      method: "GET",
      url: "/alliances?query=iron",
      headers: outsider.auth,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().alliances[0].id).toBe(allianceId);
    expect(list.json().alliances[0].memberCount).toBe(1);

    const roster = await app.inject({
      method: "GET",
      url: `/alliances/${allianceId}/members`,
      headers: outsider.auth,
    });
    expect(roster.statusCode).toBe(403);
  });
});

describe("alliance.controller input hardening", () => {
  it("400 on tags or names with symbols", async () => {
    const kingdom = await createKingdom();
    const auth = authHeader(app, kingdom.playerId, kingdom.id);
    expect((await create(auth, { tag: "<b>" })).statusCode).toBe(400);
    expect((await create(auth, { tag: "A B" })).statusCode).toBe(400);
    expect((await create(auth, { name: "<script>" })).statusCode).toBe(400);
    expect((await create(auth, { description: "<size=200>hi" })).statusCode).toBe(400);
    expect((await create(auth, { name: "Iron Wolves" })).statusCode).toBe(201);
  });

  it("403 when applying to or joining an invite-only alliance uninvited", async () => {
    const leaderKingdom = await createKingdom();
    const leaderAuth = authHeader(app, leaderKingdom.playerId, leaderKingdom.id);
    const created = await create(leaderAuth, { joinType: "invite_only" });
    const allianceId = created.json().alliance.id as string;
    const outsiderKingdom = await createKingdom();
    const outsiderAuth = authHeader(app, outsiderKingdom.playerId, outsiderKingdom.id);

    const applied = await app.inject({
      method: "POST",
      url: `/alliances/${allianceId}/applications`,
      headers: outsiderAuth,
      payload: {},
    });
    expect(applied.statusCode).toBe(403);

    const joined = await app.inject({
      method: "POST",
      url: `/alliances/${allianceId}/members`,
      headers: outsiderAuth,
    });
    expect(joined.statusCode).toBe(403);
  });
});
