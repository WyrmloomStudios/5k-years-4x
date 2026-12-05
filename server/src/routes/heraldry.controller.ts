import type { FastifyInstance } from "fastify";

export default async function heraldryRoutes(app: FastifyInstance) {
  app.get("/options", async (_req, reply) => {
    try {
      const options = await app.heraldry.getOptions();
      return reply.send({ options });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
