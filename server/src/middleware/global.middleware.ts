import type { FastifyRequest, FastifyReply } from "fastify";

export interface JwtPayload {
  playerId: string;
  kingdomId: string;
}

declare module "fastify" {
  interface FastifyRequest {
    player: JwtPayload;
  }
}

const PUBLIC_ROUTES: { method: string; url: string }[] = [
  { method: "POST", url: "/auth/register" },
  { method: "POST", url: "/auth/login" },
  { method: "GET", url: "/health" },
  { method: "GET", url: "/test/" },
  { method: "POST", url: "/test/" },
];

function isPublicRoute(req: FastifyRequest): boolean {
  return PUBLIC_ROUTES.some(
    (route) => route.method === req.method && req.url.startsWith(route.url),
  );
}

export async function globalAuth(req: FastifyRequest, reply: FastifyReply) {
  if (isPublicRoute(req)) return;

  try {
    const auth = req.headers.authorization;
    if (!auth) {
      console.log(`[Auth] No auth header`);
      return reply.status(401).send({ error: "Unauthorized" });
    }

    const token = auth.replace("Bearer ", "");
    const payload = req.server.jwt.verify(token) as {
      playerId: string;
      kingdomId: string;
    };
    req.player = payload;
  } catch (err: any) {
    console.log(`[Auth] Failed: ${err.message}`);
    return reply.status(401).send({ error: "Unauthorized" });
  }
}
