using System;
using System.Collections.Generic;

public static class AllianceRanks
{
    public class Definition
    {
        public string Rank;
        public string Name;
        public int Level;
        public bool IsOffice;
        public bool CanInvite;
        public bool CanKick;
        public bool CanPromote;
        public bool CanBuild;
    }

    public static readonly Definition[] All =
    {
        new Definition { Rank = "leader", Name = "Leader", Level = 6, IsOffice = true, CanInvite = true, CanKick = true, CanPromote = true, CanBuild = true },
        new Definition { Rank = "marshal", Name = "Marshal", Level = 5, IsOffice = true, CanInvite = true, CanKick = true, CanPromote = true, CanBuild = true },
        new Definition { Rank = "diplomat", Name = "Diplomat", Level = 5, IsOffice = true, CanInvite = true, CanBuild = true },
        new Definition { Rank = "warlord", Name = "Warlord", Level = 5, IsOffice = true, CanInvite = true, CanKick = true, CanBuild = true },
        new Definition { Rank = "chancellor", Name = "Chancellor", Level = 5, IsOffice = true, CanInvite = true, CanKick = true, CanBuild = true },
        new Definition { Rank = "r4", Name = "R4", Level = 4, CanInvite = true, CanBuild = true },
        new Definition { Rank = "r3", Name = "R3", Level = 3, CanInvite = true },
        new Definition { Rank = "r2", Name = "R2", Level = 2 },
        new Definition { Rank = "r1", Name = "R1", Level = 1 },
    };

    private static readonly string[] Ladder =
    {
        "r1", "r2", "r3", "r4", "chancellor", "warlord", "diplomat", "marshal",
    };

    private static readonly Dictionary<string, Definition> ByRank = BuildIndex();

    private static Dictionary<string, Definition> BuildIndex()
    {
        var index = new Dictionary<string, Definition>(StringComparer.Ordinal);
        foreach (Definition definition in All) index[definition.Rank] = definition;
        return index;
    }

    public static Definition Get(string rank)
    {
        if (rank != null && ByRank.TryGetValue(rank, out Definition definition)) return definition;
        return ByRank["r1"];
    }

    public static bool CanKick(string actorRank, string targetRank)
    {
        Definition actor = Get(actorRank);
        return actor.CanKick && Get(targetRank).Level < actor.Level;
    }

    public static bool CanAssign(string actorRank, string targetRank, string newRank)
    {
        Definition actor = Get(actorRank);
        Definition target = Get(targetRank);
        Definition wanted = Get(newRank);
        if (newRank == "leader") return actorRank == "leader";
        if (!actor.CanPromote) return false;
        if (target.Level >= actor.Level) return false;
        return wanted.Level < actor.Level;
    }

    public static string NextUp(string actorRank, string targetRank)
    {
        int index = Array.IndexOf(Ladder, targetRank);
        if (index < 0 || index + 1 >= Ladder.Length) return null;
        string candidate = Ladder[index + 1];
        return CanAssign(actorRank, targetRank, candidate) ? candidate : null;
    }

    public static string NextDown(string actorRank, string targetRank)
    {
        int index = Array.IndexOf(Ladder, targetRank);
        if (index <= 0) return null;
        string candidate = Ladder[index - 1];
        return CanAssign(actorRank, targetRank, candidate) ? candidate : null;
    }
}
