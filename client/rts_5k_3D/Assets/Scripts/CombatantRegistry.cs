using UnityEngine;
using System.Collections.Generic;

public static class CombatantRegistry {
    private static Dictionary<string, Combatant> combatants = new Dictionary<string, Combatant>();

    public static void Register(Combatant combatant) => combatants[combatant.combatantId] = combatant;
    public static void Unregister(Combatant combatant) => combatants.Remove(combatant.combatantId);
    
    public static Combatant Get(string id) {
        combatants.TryGetValue(id, out Combatant combatant);
        return combatant;
    }
}