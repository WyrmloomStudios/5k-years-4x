using System;
using System.Collections.Generic;
using UnityEngine;

[CreateAssetMenu(fileName = "CastleVisualCatalog", menuName = "5KYears/Castle Visual Catalog")]
public class CastleVisualCatalog : ScriptableObject
{
    [Tooltip("Width in world units the castle model is scaled to fill on the world map.")]
    [SerializeField] private float footprintSize = 3f;
    [SerializeField] private List<CastleTierVisual> tiers = new List<CastleTierVisual>();

    public float FootprintSize => footprintSize;
    public IReadOnlyList<CastleTierVisual> Tiers => tiers;

    public CastleTierVisual TierFor(int castleLevel)
    {
        CastleTierVisual best = null;
        foreach (CastleTierVisual tier in tiers)
        {
            if (tier.minimumLevel > castleLevel) continue;
            if (best == null || tier.minimumLevel > best.minimumLevel) best = tier;
        }
        return best;
    }
}

[Serializable]
public class CastleTierVisual
{
    public int minimumLevel = 1;
    [Tooltip("Name of the Blender pipeline model (Tools/Blender) whose prefab fills this tier on import.")]
    public string generatedModelName;
    public GameObject prefab;
}
