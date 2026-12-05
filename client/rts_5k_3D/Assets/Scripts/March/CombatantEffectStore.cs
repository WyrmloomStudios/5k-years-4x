using System;
using System.Collections.Generic;

public static class CombatantEffectStore
{
    private static readonly Dictionary<string, CombatantEffect[]> effectsByCombatantId = new Dictionary<string, CombatantEffect[]>();

    public static void Apply(CombatantEffectsEntry entry)
    {
        if (entry == null || string.IsNullOrEmpty(entry.combatantId)) return;
        CombatantEffect[] effects = entry.effects ?? Array.Empty<CombatantEffect>();
        if (effects.Length == 0) effectsByCombatantId.Remove(entry.combatantId);
        else effectsByCombatantId[entry.combatantId] = effects;
        CombatantRegistry.Get(entry.combatantId)?.SetEffects(effects);
    }

    public static void Replace(CombatantEffectsEntry[] entries)
    {
        HashSet<string> kept = new HashSet<string>();
        if (entries != null)
            foreach (CombatantEffectsEntry entry in entries)
                if (entry != null && !string.IsNullOrEmpty(entry.combatantId)) kept.Add(entry.combatantId);

        List<string> dropped = new List<string>();
        foreach (string combatantId in effectsByCombatantId.Keys)
            if (!kept.Contains(combatantId)) dropped.Add(combatantId);
        foreach (string combatantId in dropped)
            Apply(new CombatantEffectsEntry { combatantId = combatantId, effects = Array.Empty<CombatantEffect>() });

        if (entries == null) return;
        foreach (CombatantEffectsEntry entry in entries) Apply(entry);
    }

    public static CombatantEffect[] Get(string combatantId)
    {
        if (string.IsNullOrEmpty(combatantId)) return Array.Empty<CombatantEffect>();
        return effectsByCombatantId.TryGetValue(combatantId, out CombatantEffect[] effects) ? effects : Array.Empty<CombatantEffect>();
    }

    public static void Forget(string combatantId)
    {
        if (!string.IsNullOrEmpty(combatantId)) effectsByCombatantId.Remove(combatantId);
    }
}
