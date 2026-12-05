using System.Collections.Generic;

public static class BattleRoster
{
    private static readonly Dictionary<string, HashSet<string>> membersByBattle = new Dictionary<string, HashSet<string>>();
    private static readonly Dictionary<string, string> battleByCombatant = new Dictionary<string, string>();

    public static void Note(string battleId, string combatantId)
    {
        if (string.IsNullOrEmpty(battleId) || string.IsNullOrEmpty(combatantId)) return;
        if (battleByCombatant.TryGetValue(combatantId, out string previousBattle)
            && previousBattle != battleId
            && membersByBattle.TryGetValue(previousBattle, out HashSet<string> previousMembers))
            previousMembers.Remove(combatantId);
        if (!membersByBattle.TryGetValue(battleId, out HashSet<string> members))
        {
            members = new HashSet<string>();
            membersByBattle[battleId] = members;
        }
        members.Add(combatantId);
        battleByCombatant[combatantId] = battleId;
    }

    public static void Clear(string battleId)
    {
        if (string.IsNullOrEmpty(battleId) || !membersByBattle.TryGetValue(battleId, out HashSet<string> members)) return;
        foreach (string combatantId in members) battleByCombatant.Remove(combatantId);
        membersByBattle.Remove(battleId);
    }

    public static void Forget(string combatantId)
    {
        if (string.IsNullOrEmpty(combatantId) || !battleByCombatant.TryGetValue(combatantId, out string battleId)) return;
        battleByCombatant.Remove(combatantId);
        if (membersByBattle.TryGetValue(battleId, out HashSet<string> members)) members.Remove(combatantId);
    }

    public static void CollectOthers(string combatantId, List<Combatant> results)
    {
        results.Clear();
        if (string.IsNullOrEmpty(combatantId) || !battleByCombatant.TryGetValue(combatantId, out string battleId)) return;
        if (!membersByBattle.TryGetValue(battleId, out HashSet<string> members)) return;
        foreach (string otherId in members)
        {
            if (otherId == combatantId) continue;
            Combatant other = CombatantRegistry.Get(otherId);
            if (other != null) results.Add(other);
        }
    }
}
