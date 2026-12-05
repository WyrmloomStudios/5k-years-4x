using UnityEngine;
using System.Collections.Generic;

[CreateAssetMenu(menuName = "City/Building Definition", fileName = "NewBuilding")]
public class BuildingDefinition : ScriptableObject
{
    [Tooltip("Stable unique id, e.g. 'barracks'. Lowercase, no spaces. This is what gets saved — never change it once shipped.")]
    public string Id;
    public string DisplayName;

    [Tooltip("One prefab per faction. Its visual should be centered on its own origin, sitting ON the ground (pivot at base).")]
    public List<FactionPrefab> Prefabs = new List<FactionPrefab>();

    [Header("Footprint (world units)")]
    [Tooltip("Size on the ground: X = width, Y = depth. Rotation swaps these.")]
    public Vector2 Footprint = new Vector2(4f, 4f);

    [Tooltip("Extra empty space required around the building. 0 = buildings can touch.")]
    public float Padding = 0.25f;

    public GameObject GetPrefab(Faction faction)
    {
        return GetFactionPrefab(faction)?.Prefab;
    }

    public Sprite GetUiImage(Faction faction)
    {
        return GetFactionPrefab(faction)?.UiImage;
    }

    public Sprite GetUiImageLocked(Faction faction)
    {
        return GetFactionPrefab(faction)?.UiImageLocked;
    }

    FactionPrefab GetFactionPrefab(Faction faction)
    {
        if (Prefabs == null || Prefabs.Count == 0) return null;

        foreach (var fp in Prefabs)
            if (fp != null && fp.Faction == faction && fp.Prefab != null)
                return fp;

        return Prefabs[0];
    }
}

[System.Serializable]
public class FactionPrefab
{
    public Faction Faction;
    public GameObject Prefab;

    [Header("UI")]
    [Tooltip("Icon shown in build menus / building UI.")]
    public Sprite UiImage;

    [Tooltip("Locked/silhouette ('blacked out') icon, shown before the building is unlocked.")]
    public Sprite UiImageLocked;
}