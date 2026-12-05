using System;
using UnityEngine;

public class AllianceBuildingMarker : MonoBehaviour
{
    public string BuildingId { get; private set; }
    public AllianceBuildingData Data { get; private set; }

    public event Action<AllianceBuildingData> DataChanged;

    private AllianceBuildingNameplate nameplate;
    private SelectionRing ring;
    private AllianceTerritoryOverlay territory;
    private float nextNameplateTick;

    private static readonly Color FriendlyBorder = new Color(0.35f, 0.9f, 0.4f, 0.95f);
    private static readonly Color HostileBorder = new Color(0.95f, 0.3f, 0.25f, 0.95f);

    public void SetTerritory(AllianceTerritoryOverlay overlay)
    {
        territory = overlay;
        RefreshTerritory();
    }

    private void RefreshTerritory()
    {
        if (territory == null || Data == null || WorldMapManager.Instance == null) return;
        float worldRadius = 0f;
        if (Data.IsBuilt && Data.territoryRadius > 0f)
        {
            Vector3 origin = WorldMapManager.Instance.CoordToWorldPos((float)Data.mapX, (float)Data.mapY);
            Vector3 edge = WorldMapManager.Instance.CoordToWorldPos(Data.mapX + Data.territoryRadius, (float)Data.mapY);
            worldRadius = Vector3.Distance(origin, edge);
        }
        bool friendly = Data.IsOwnAlliance;
        territory.Configure(worldRadius, friendly ? FriendlyBorder : HostileBorder);
    }

    public void SetRing(SelectionRing selectionRing)
    {
        ring = selectionRing;
        RefreshRing();
    }

    private void RefreshRing()
    {
        if (ring == null || Data == null) return;
        ring.SetStandoffDistance(Data.radius);
        ring.SetStance(SelectionRing.StanceFor(Data.IsOwnAlliance));
    }

    public void Init(AllianceBuildingData data, AllianceBuildingNameplate plate)
    {
        Data = data;
        BuildingId = data.id;
        nameplate = plate;
        gameObject.name = $"AllianceBuilding {data.type} {data.id}";
        RefreshNameplate();
    }

    public void ApplyData(AllianceBuildingData data)
    {
        if (data == null) return;
        if (Data != null && data.version < Data.version) return;
        Data = data;
        RefreshNameplate();
        RefreshRing();
        RefreshTerritory();
        DataChanged?.Invoke(data);
    }

    private void Update()
    {
        if (Data == null || nameplate == null || Data.IsBuilt) return;
        if (Time.time < nextNameplateTick) return;
        nextNameplateTick = Time.time + 1f;
        nameplate.SetProgress(Data.Progress01(ServerClock.UtcNow), Data.IsBuilt);
    }

    private void RefreshNameplate()
    {
        if (nameplate == null || Data == null) return;
        nameplate.Show(
            Data.allianceTag,
            AllianceBuildingPanel.TitleFor(Data),
            Data.IsOwnAlliance,
            Data.IsBuilt,
            Data.Progress01(ServerClock.UtcNow),
            Data.garrisonTroops);
    }
}
