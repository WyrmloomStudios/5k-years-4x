using System;
using System.Collections.Generic;
using UnityEngine;

#if UNITY_EDITOR
using UnityEditor;
#endif

public class NpcRegionGizmoDrawer : MonoBehaviour
{
    [Header("Display")]
    [Tooltip("Height of the wireframe box in world units. Purely visual.")]
    [SerializeField] private float boxHeight = 1f;
    [Tooltip("Show the region name + tier as a label on the box.")]
    [SerializeField] private bool showLabels = true;

    private readonly List<NpcSpawnRegionData> regions = new();
    private bool fetched;

    private async void Start()
    {
        try
        {
            var response = await ApiClient.Instance.Get<NpcSpawnRegionsResponse>("/npcs/regions");
            if (response?.regions != null)
                regions.AddRange(response.regions);
            fetched = true;
        }
        catch (System.Exception e)
        {
            Debug.LogWarning($"[NpcRegionGizmoDrawer] Failed to fetch regions: {e.Message}");
        }
    }

    private void OnDrawGizmos()
    {
        if (!fetched || WorldMapManager.Instance == null) return;

        foreach (var region in regions)
        {
            var corner1 = WorldMapManager.Instance.CoordToWorldPos(region.minX, region.minY);
            var corner2 = WorldMapManager.Instance.CoordToWorldPos(region.maxX, region.maxY);

            var center = new Vector3(
                (corner1.x + corner2.x) * 0.5f,
                boxHeight * 0.5f,
                (corner1.z + corner2.z) * 0.5f
            );
            var size = new Vector3(
                Mathf.Abs(corner2.x - corner1.x),
                boxHeight,
                Mathf.Abs(corner2.z - corner1.z)
            );

            Gizmos.color = ColorForTier(region.tierMin);
            Gizmos.DrawWireCube(center, size);

#if UNITY_EDITOR
            if (showLabels)
            {
                var labelPos = new Vector3(center.x, center.y + boxHeight * 0.5f + 0.5f, center.z);
                Handles.Label(labelPos, $"{region.name}\nT{region.tierMin}-{region.tierMax} • {region.targetDensity}");
            }
#endif
        }
    }

    private static Color ColorForTier(int tier)
    {
        float t = Mathf.InverseLerp(1f, 6f, tier);
        return Color.Lerp(Color.green, Color.red, t);
    }
}

[Serializable]
public class NpcSpawnRegionData
{
    public string id;
    public string name;
    public int minX;
    public int minY;
    public int maxX;
    public int maxY;
    public int targetDensity;
    public int tierMin;
    public int tierMax;
}

[Serializable]
public class NpcSpawnRegionsResponse
{
    public NpcSpawnRegionData[] regions;
}
