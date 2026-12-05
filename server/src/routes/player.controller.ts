import type { FastifyInstance } from "fastify";

export default async function playerRoutes(app: FastifyInstance) {
  app.get("/me", async (req, reply) => {
    const player = await app.players.findById(req.player.playerId);
    if (!player) return reply.status(404).send({ error: "Player not found" });
    return player;
  });

  app.get("/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const player = await app.players.findPublicById(id);
    if (!player) return reply.status(404).send({ error: "Player not found" });
    return player;
  });
}
