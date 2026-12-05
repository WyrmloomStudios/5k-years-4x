using UnityEngine;

[CreateAssetMenu(fileName = "TroopVisualCatalog", menuName = "Troops/Troop Visual Catalog")]
public class TroopVisualCatalog : ScriptableObject
{
    [System.Serializable]
    public class Entry
    {
        [Tooltip("Server troop type this prefab renders: infantry, cavalry, archer, spearmen or siege.")]
        public string troopType;
        [Tooltip("Faction this prefab renders (orc, human, dwarf). Leave empty to match any faction.")]
        public string faction;
        [Tooltip("Upgrade tier this prefab renders (1+). Leave 0 to match any tier.")]
        public int tier;
        public GameObject prefab;
    }

    [SerializeField] private Entry[] entries;
    [Tooltip("Stand-in model for the commander and lieutenant until they have prefabs of their own. Leave empty to reuse the faction's infantry prefab.")]
    [SerializeField] private GameObject leaderPlaceholder;

    public GameObject FindLeaderPrefab(string faction)
    {
        if (leaderPlaceholder != null) return leaderPlaceholder;
        GameObject infantry = FindPrefab("infantry", faction, 0);
        if (infantry != null) return infantry;
        if (entries == null) return null;
        foreach (Entry entry in entries)
        {
            if (entry != null && entry.prefab != null) return entry.prefab;
        }
        return null;
    }

    public GameObject FindPrefab(string troopType, string faction, int tier)
    {
        if (entries == null) return null;

        GameObject best = null;
        int bestScore = -1;
        foreach (var entry in entries)
        {
            if (entry == null || entry.prefab == null) continue;
            if (entry.troopType != troopType) continue;

            bool factionSet = !string.IsNullOrEmpty(entry.faction);
            if (factionSet && entry.faction != faction) continue;

            bool tierSet = entry.tier > 0;
            if (tierSet && entry.tier != tier) continue;

            int score = (factionSet ? 2 : 0) + (tierSet ? 1 : 0);
            if (score > bestScore)
            {
                bestScore = score;
                best = entry.prefab;
            }
        }
        return best;
    }
}
