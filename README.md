# 5K Years 4X

Source code for a multiplayer 4X strategy game: an authoritative TypeScript game server and a Unity client.

This repository contains code only. Art, audio, scenes, prefabs and third-party packages are not included, so the Unity project will not open or build from this repository alone.

## Layout

| Path | Contents |
| --- | --- |
| `server/` | Game server: Fastify HTTP API, Colyseus real-time rooms, PostgreSQL via Drizzle ORM, Redis, Vitest test suite |
| `server/src/services/` | Game rules: battles, marches, alliances, buildings, crafting, commanders, mail, chat |
| `server/src/db/` | Schema, migrations and seed data |
| `client/rts_5k_3D/Assets/Scripts/` | Unity C# gameplay, networking and UI code |
| `client/rts_5k_3D/Assets/Editor/` | Unity editor tooling |
| `client/rts_5k_3D/Assets/Shaders/` | Custom URP shaders |

## Running the server

Requires Node.js and PostgreSQL.

```
cd server
npm install
cp .env.example .env
npm run db:migrate
npm run dev
```

Tests run with `npm test` against the database named in `TEST_DATABASE_URL`.

## License

Copyright (c) 2026 Wyrmloom Studios. All rights reserved.

This source is published for portfolio and reference purposes only. No license is granted to use, copy, modify, or distribute this code, in whole or in part.
