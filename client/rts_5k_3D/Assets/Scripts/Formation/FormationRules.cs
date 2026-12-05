using System.Collections.Generic;

public sealed class FormationRule
{
    public string[] RequiredTroopTypes;
    public float MinTroopShare;
    public float FrontArcDegrees;
    public float RearArcDegrees;
    public float FormSeconds;
    public float UnformSeconds;
    public bool HoldsWhileMoving;
}

public static class FormationRules
{
    private static readonly Dictionary<string, FormationRule> rules = new Dictionary<string, FormationRule>
    {
        ["spear_wall"] = new FormationRule
        {
            RequiredTroopTypes = new[] { "spearmen" },
            MinTroopShare = 0.9f,
            FrontArcDegrees = 60f,
            RearArcDegrees = 120f,
            FormSeconds = 8f,
            UnformSeconds = 6f,
        },
        ["wedge"] = new FormationRule
        {
            RequiredTroopTypes = new[] { "cavalry" },
            MinTroopShare = 0.9f,
            FrontArcDegrees = 60f,
            RearArcDegrees = 120f,
            FormSeconds = 4f,
            UnformSeconds = 2f,
            HoldsWhileMoving = true,
        },
    };

    public static bool HoldsWhileMoving(string key) => TryGet(key, out FormationRule rule) && rule.HoldsWhileMoving;

    public static bool TryGet(string key, out FormationRule rule) => rules.TryGetValue(key ?? "", out rule);

    public static bool Supports(string key, MarchTroopRow[] troops)
    {
        if (!TryGet(key, out FormationRule rule) || troops == null) return false;
        int total = 0;
        int matching = 0;
        foreach (MarchTroopRow row in troops)
        {
            if (row == null || row.count <= 0) continue;
            total += row.count;
            if (System.Array.IndexOf(rule.RequiredTroopTypes, row.type) >= 0) matching += row.count;
        }
        return total > 0 && matching / (float)total >= rule.MinTroopShare;
    }
}
