import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { factionEnum } from "../db/schema.js";
import { isDevAccountEmail } from "../config/dev.config.js";

const USERNAME_PATTERN = /^[\p{L}\p{N}_.-]+$/u;
const KINGDOM_NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} '\-_.]*$/u;

const registerSchema = z.object({
  username: z.string().trim().min(3).max(32).regex(USERNAME_PATTERN),
  email: z
    .string()
    .email()
    .refine((email) => !isDevAccountEmail(email), "Reserved email domain"),
  password: z.string().min(8).max(64),
  kingdomName: z.string().trim().min(3).max(64).regex(KINGDOM_NAME_PATTERN),
  faction: z.enum(factionEnum.enumValues),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export default async function authRoutes(app: FastifyInstance) {
  app.post("/register", async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const { player, kingdom } = await app.auth.register(parsed.data);

      const token = app.jwt.sign(
        {
          playerId: player.id,
          kingdomId: kingdom.id,
        },
        { expiresIn: "7d" },
      );

      return reply.status(201).send({
        token,
        player: {
          id: player.id,
          username: player.username,
          email: player.email,
        },
        kingdom: {
          id: kingdom.id,
          name: kingdom.name,
          faction: kingdom.faction,
          mapX: kingdom.mapX,
          mapY: kingdom.mapY,
        },
      });
    } catch (err: any) {
      if (err.message === "EMAIL_TAKEN") {
        return reply.status(409).send({ error: "Email already in use" });
      }
      if (err.message === "USERNAME_TAKEN") {
        return reply.status(409).send({ error: "Username already taken" });
      }
      if (err.message === "KINGDOM_NAME_TAKEN") {
        return reply.status(409).send({ error: "Kingdom name already taken" });
      }
      if (err.message === "MAP_BUSY") {
        return reply
          .status(503)
          .send({ error: "The map is busy, try again in a moment" });
      }
      if (err.message === "NO_KINGDOM_SPOT") {
        return reply
          .status(503)
          .send({ error: "No free spot on the map for a new kingdom" });
      }
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/login", async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const player = await app.auth.login(parsed.data);

      const token = app.jwt.sign(
        {
          playerId: player.id,
          kingdomId: player.kingdom?.id,
        },
        { expiresIn: "7d" },
      );

      return reply.send({
        token,
        player: {
          id: player.id,
          username: player.username,
          email: player.email,
        },
        kingdom: player.kingdom,
      });
    } catch (err: any) {
      if (err.message === "INVALID_CREDENTIALS") {
        return reply.status(401).send({ error: "Invalid email or password" });
      }
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
