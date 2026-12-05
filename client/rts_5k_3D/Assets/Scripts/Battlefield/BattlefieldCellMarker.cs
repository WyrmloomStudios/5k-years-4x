using System.Collections.Generic;
using UnityEngine;

public class BattlefieldCellMarker : MonoBehaviour
{
    private int bodyTag;
    private int bloodTag;
    private int placedBodies = -1;
    private int placedBlood = -1;
    private string placedMixSignature;
    private int allottedBodies;
    private BattlefieldCellData data;
    private float cellSize;

    public string CellId { get; private set; }
    public int CellX { get; private set; }
    public int CellY { get; private set; }
    public float Casualties => data != null ? Mathf.Max(0f, data.casualties) : 0f;
    public int DesiredBodies { get; private set; }

    public void Identify(string id, int cellX, int cellY)
    {
        CellId = id;
        CellX = cellX;
        CellY = cellY;
    }

    private void Awake()
    {
        CorpseField field = CorpseField.Ensure();
        bodyTag = field.NextTag();
        bloodTag = field.NextTag();
    }

    public void Apply(BattlefieldCellData incoming, float size)
    {
        BattlefieldManager manager = BattlefieldManager.Instance;
        if (manager == null || incoming == null) return;
        data = incoming;
        cellSize = size;
        DesiredBodies = Mathf.Clamp(
            Mathf.RoundToInt(Mathf.Sqrt(Casualties) * manager.BodiesPerSqrtCasualties),
            Casualties > 0f ? 1 : 0,
            manager.MaxBodiesPerCell);
        PlaceBlood(manager);
        PlaceBodies(manager);
    }

    public void Repaint()
    {
        placedBodies = -1;
        placedBlood = -1;
        BattlefieldManager manager = BattlefieldManager.Instance;
        if (manager == null || data == null) return;
        PlaceBlood(manager);
        PlaceBodies(manager);
    }

    public void SetBodyAllotment(int bodies)
    {
        allottedBodies = Mathf.Max(0, bodies);
        BattlefieldManager manager = BattlefieldManager.Instance;
        if (manager == null || data == null) return;
        if (placedBodies > 0 && CorpseField.Instance != null && CorpseField.Instance.BodiesEnabled && CorpseField.Instance.CountTag(bodyTag) < placedBodies)
        {
            Debug.Log($"[Battlefield] cell {CellId} lost bodies ({CorpseField.Instance.CountTag(bodyTag)}/{placedBodies}); re-placing");
            placedBodies = -1;
        }
        PlaceBodies(manager);
    }

    private bool TryCellRect(out Rect rect, out WorldMapManager map)
    {
        map = WorldMapManager.Instance;
        rect = default;
        if (map == null || data == null) return false;
        Vector3 minCorner = map.CoordToWorldPos(data.cellX * cellSize, data.cellY * cellSize);
        Vector3 maxCorner = map.CoordToWorldPos((data.cellX + 1) * cellSize, (data.cellY + 1) * cellSize);
        rect = Rect.MinMaxRect(
            Mathf.Min(minCorner.x, maxCorner.x), Mathf.Min(minCorner.z, maxCorner.z),
            Mathf.Max(minCorner.x, maxCorner.x), Mathf.Max(minCorner.z, maxCorner.z));
        return true;
    }

    private static float Gaussian(System.Random random)
    {
        double first = 1.0 - random.NextDouble();
        double second = random.NextDouble();
        return (float)(System.Math.Sqrt(-2.0 * System.Math.Log(first)) * System.Math.Cos(2.0 * System.Math.PI * second));
    }

    private static Vector3 SoftPoint(System.Random random, Rect rect, float groundY, float spread)
    {
        float halfWidth = rect.width * 0.5f;
        float halfHeight = rect.height * 0.5f;
        float dx = Mathf.Clamp(Gaussian(random) * spread, -1.1f, 1.1f) * halfWidth;
        float dz = Mathf.Clamp(Gaussian(random) * spread, -1.1f, 1.1f) * halfHeight;
        return new Vector3(rect.center.x + dx, groundY, rect.center.y + dz);
    }

    private void PlaceBlood(BattlefieldManager manager)
    {
        int pools = Mathf.Clamp(Mathf.RoundToInt(Mathf.Sqrt(Casualties) * manager.BloodPerSqrtCasualties), Casualties > 0f ? 1 : 0, manager.MaxBloodPerCell);
        if (pools == placedBlood) return;
        placedBlood = pools;
        BattlefieldDecals decals = BattlefieldDecals.Ensure();
        decals.RemoveTag(bloodTag);
        if (!TryCellRect(out Rect rect, out WorldMapManager map) || pools <= 0) return;
        decals.ClearLocalInRect(rect);
        transform.position = new Vector3(rect.center.x, map.GroundY, rect.center.y);
        System.Random random = new System.Random(unchecked(data.cellX * 73856093 ^ data.cellY * 19349663 ^ 0x5bd1e995));
        for (int index = 0; index < pools; index++)
            decals.PoolTagged(bloodTag, SoftPoint(random, rect, map.GroundY, manager.PlacementSpread), random);
    }

    private void PlaceBodies(BattlefieldManager manager)
    {
        int bodies = Mathf.Min(DesiredBodies, allottedBodies);
        string mixSignature = MixSignature(data.mix);
        if (bodies == placedBodies && mixSignature == placedMixSignature) return;

        CorpseField field = CorpseField.Ensure();
        field.RemoveTag(bodyTag);
        placedBodies = bodies;
        placedMixSignature = mixSignature;

        TroopVisualCatalog catalog = MarchManager.Instance != null ? MarchManager.Instance.TroopVisualCatalog : null;
        if (!TryCellRect(out Rect rect, out WorldMapManager map) || catalog == null || bodies <= 0) return;
        field.ClearLocalInRect(rect);

        List<(GameObject prefab, float weight)> looks = ResolveLooks(data.mix, catalog);
        if (looks.Count == 0) return;
        float totalWeight = 0f;
        foreach ((GameObject _, float weight) in looks) totalWeight += weight;

        Vector3 troopScale = MarchManager.Instance != null ? MarchManager.Instance.TroopVisualScale : Vector3.one;
        System.Random random = new System.Random(unchecked(data.cellX * 73856093 ^ data.cellY * 19349663));
        for (int index = 0; index < bodies; index++)
        {
            float pick = (float)random.NextDouble() * totalWeight;
            GameObject prefab = looks[looks.Count - 1].prefab;
            foreach ((GameObject candidate, float weight) in looks)
            {
                pick -= weight;
                if (pick <= 0f) { prefab = candidate; break; }
            }
            Vector3 position = SoftPoint(random, rect, map.GroundY, manager.PlacementSpread);
            Quaternion rotation = Quaternion.Euler(0f, (float)random.NextDouble() * 360f, 0f);
            field.Drop(prefab, position, rotation, Vector3.Scale(troopScale, prefab.transform.localScale), bodyTag);
        }
    }

    private static List<(GameObject prefab, float weight)> ResolveLooks(BattlefieldMixEntry[] mix, TroopVisualCatalog catalog)
    {
        List<(GameObject, float)> looks = new List<(GameObject, float)>();
        if (mix == null) return looks;
        foreach (BattlefieldMixEntry entry in mix)
        {
            if (entry == null || entry.count <= 0f) continue;
            GameObject prefab = catalog.FindPrefab(entry.type, entry.faction, entry.tier);
            if (prefab != null) looks.Add((prefab, entry.count));
        }
        return looks;
    }

    private static string MixSignature(BattlefieldMixEntry[] mix)
    {
        if (mix == null) return "";
        float total = 0f;
        foreach (BattlefieldMixEntry entry in mix) if (entry != null) total += Mathf.Max(0f, entry.count);
        System.Text.StringBuilder builder = new System.Text.StringBuilder();
        foreach (BattlefieldMixEntry entry in mix)
        {
            if (entry == null) continue;
            int share = total > 0f ? Mathf.RoundToInt(entry.count / total * 20f) : 0;
            if (share <= 0) continue;
            builder.Append(entry.type).Append('|').Append(entry.faction).Append('|').Append(entry.tier)
                .Append('=').Append(share).Append(';');
        }
        return builder.ToString();
    }

    private void OnDestroy()
    {
        if (CorpseField.Instance != null) CorpseField.Instance.RemoveTag(bodyTag);
        if (BattlefieldDecals.Instance != null) BattlefieldDecals.Instance.RemoveTag(bloodTag);
    }
}
