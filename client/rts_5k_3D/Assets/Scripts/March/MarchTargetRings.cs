using UnityEngine;

[RequireComponent(typeof(MarchMarker))]
public class MarchTargetRings : MonoBehaviour
{
    private const float KingdomStandoffTiles = 2f;

    private static WorldRing sharedTargetRing;
    private static MarchTargetRings targetRingOwner;

    private static readonly Color RangeColor = new Color(0.55f, 0.8f, 1f, 0.55f);
    private static readonly Color TargetColor = new Color(0.7f, 0.7f, 0.7f, 0.9f);
    private const float RangeWidth = 0.05f;
    private const float TargetWidth = 0.07f;

    private MarchMarker marker;
    private WorldRing rangeRing;

    private void Awake()
    {
        marker = GetComponent<MarchMarker>();
    }

    private void OnEnable()
    {
        if (SelectionManager.Instance != null)
            SelectionManager.Instance.OnSelectionChanged += HandleSelectionChanged;
        Refresh();
    }

    private void OnDisable()
    {
        if (SelectionManager.Instance != null)
            SelectionManager.Instance.OnSelectionChanged -= HandleSelectionChanged;
        Hide();
    }

    private void HandleSelectionChanged(Selectable current) => Refresh();

    public void Refresh()
    {
        Selectable current = SelectionManager.Instance != null ? SelectionManager.Instance.Current : null;
        bool selected = current != null && current.gameObject == gameObject;
        if (!selected || marker == null || marker.Data == null || !marker.IsOwnMarch)
        {
            Hide();
            return;
        }
        ShowRangeRing();
        ShowTargetRing();
    }

    private void Hide()
    {
        if (rangeRing != null) rangeRing.SetVisible(false);
        if (targetRingOwner == this && sharedTargetRing != null)
        {
            sharedTargetRing.SetVisible(false);
            targetRingOwner = null;
        }
    }

    private static float TileWorldSize()
    {
        WorldMapManager map = WorldMapManager.Instance;
        if (map == null) return 1f;
        float size = Vector3.Distance(map.CoordToWorldPos(0f, 0f), map.CoordToWorldPos(1f, 0f));
        return size > 0f ? size : 1f;
    }

    private float RangedReachTiles()
    {
        float reach = 0f;
        if (marker.Data.troops == null) return 0f;
        foreach (MarchTroopRow row in marker.Data.troops)
        {
            if (row == null || row.count <= 0) continue;
            if (row.type != "archer" && row.type != "siege") continue;
            reach = Mathf.Max(reach, row.attackRange);
        }
        return reach;
    }

    private void ShowRangeRing()
    {
        float reach = RangedReachTiles();
        if (reach <= 0f)
        {
            if (rangeRing != null) rangeRing.SetVisible(false);
            return;
        }
        if (rangeRing == null) rangeRing = WorldRing.Attach(transform, "RangeRing");
        float radius = (marker.Data.standoffRadius + reach) * TileWorldSize();
        rangeRing.Configure(radius, RangeColor, RangeWidth);
        rangeRing.SetVisible(true);
    }

    private void ShowTargetRing()
    {
        if (!TryResolveTarget(out Transform target, out float radius))
        {
            if (targetRingOwner == this && sharedTargetRing != null) sharedTargetRing.SetVisible(false);
            return;
        }
        if (sharedTargetRing == null) sharedTargetRing = WorldRing.Attach(target, "TargetRing");
        else sharedTargetRing.SetParentTarget(target);
        targetRingOwner = this;
        sharedTargetRing.Configure(radius, TargetColor, TargetWidth);
        sharedTargetRing.SetVisible(true);
    }

    private bool TryResolveTarget(out Transform target, out float radius)
    {
        MarchData data = marker.Data;
        float tile = TileWorldSize();
        target = null;
        radius = 0f;

        if (!string.IsNullOrEmpty(data.followMarchId) && MarchManager.Instance != null
            && MarchManager.Instance.TryGetMarch(data.followMarchId, out MarchMarker followed))
        {
            target = followed.transform;
            radius = (followed.Data != null ? followed.Data.standoffRadius : 1f) * tile;
            return true;
        }
        if (!string.IsNullOrEmpty(data.targetNpcId) && NpcManager.Instance != null
            && NpcManager.Instance.TryGetNpc(data.targetNpcId, out NpcMarker npc))
        {
            target = npc.transform;
            radius = Mathf.Max(0.5f, npc.StandoffRadius) * tile;
            return true;
        }
        if (!string.IsNullOrEmpty(data.targetKingdomId) && WorldMapManager.Instance != null
            && WorldMapManager.Instance.TryGetKingdom(data.targetKingdomId, out KingdomMarker kingdom))
        {
            target = kingdom.transform;
            radius = KingdomStandoffTiles * tile;
            return true;
        }
        if (!string.IsNullOrEmpty(data.targetNodeId) && NodeManager.Instance != null
            && NodeManager.Instance.TryGetNode(data.targetNodeId, out NodeMarker node))
        {
            target = node.transform;
            radius = Mathf.Max(0.5f, node.Data != null ? node.Data.radius : 1f) * tile;
            return true;
        }
        if (!string.IsNullOrEmpty(data.targetAllianceBuildingId) && AllianceBuildingManager.Instance != null
            && AllianceBuildingManager.Instance.TryGetBuilding(data.targetAllianceBuildingId, out AllianceBuildingMarker building))
        {
            target = building.transform;
            radius = Mathf.Max(0.5f, building.Data != null ? building.Data.radius : 1f) * tile;
            return true;
        }
        return false;
    }
}
