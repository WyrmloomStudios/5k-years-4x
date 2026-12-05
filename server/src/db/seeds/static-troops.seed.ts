import type { DB } from "../index.js";
import { troopStats, troops } from "../schema.js";
import { STATIC_TROOPS } from "./troops.js";

export async function seedStaticTroops(db: DB) {
  const existing = await db.select({ id: troops.id }).from(troops).limit(1);
  if (existing.length > 0) return;

  await db.transaction(async (tx) => {
    const statsRows = await tx
      .insert(troopStats)
      .values(
        STATIC_TROOPS.map(
          ({
            name: _n,
            type: _t,
            faction: _f,
            tier: _tier,
            iconKey: _icon,
            fullImageKey: _fullImage,
            ...stats
          }) => stats,
        ),
      )
      .returning({ id: troopStats.id });

    await tx.insert(troops).values(
      STATIC_TROOPS.map((t, i) => ({
        name: t.name,
        type: t.type,
        faction: t.faction,
        tier: t.tier,
        iconKey: t.iconKey,
        fullImageKey: t.fullImageKey,
        troopStatsId: statsRows[i]!.id,
      })),
    );
  });
}
