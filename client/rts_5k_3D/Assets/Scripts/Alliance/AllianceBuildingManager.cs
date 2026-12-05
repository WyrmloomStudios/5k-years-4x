using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.UIElements;

public class AllianceBuildingManager : ViewportStreamer<AllianceBuildingData, AllianceBuildingMarker>
{
    public static AllianceBuildingManager Instance { get; private set; }

    [Header("References")]
    [SerializeField] private Transform buildingLayer;

    [Header("Prefabs")]
    [SerializeField] private GameObject flagPrefab;
    [SerializeField] private Vector3 fallbackColliderSize = new Vector3(2f, 3f, 2f);
    [Tooltip("uGUI panel pinned to the bottom of the screen while a building is selected. Built by the installer.")]
    [SerializeField] private GameObject actionsPanelPrefab;
    [Tooltip("uGUI menu opened by holding on empty ground; lists what can be built there. Built by the installer.")]
    [SerializeField] private GameObject buildMenuPrefab;


    [Header("World UI")]
    [Tooltip("World-space panel settings shared with the kingdom nameplates and node panels. Wired by Tools/5KYears/Install Alliance Buildings.")]
    [SerializeField] private PanelSettings worldPanelSettings;
    [SerializeField] private VisualTreeAsset nameplateTree;
    [Tooltip("Local offset of the nameplate inside its billboarded pivot; negative Z lifts it toward the camera.")]
    [SerializeField] private Vector3 nameplateOffset = new Vector3(0f, 0f, -3.5f);

    [Header("Placement HUD")]
    [Tooltip("Screen-space panel settings for the placement banner (the chat window's settings are reused).")]
    [SerializeField] private PanelSettings hudPanelSettings;
    [SerializeField] private VisualTreeAsset bannerTree;

    public GameObject FlagPrefab => flagPrefab;
    public GameObject PanelPrefab => actionsPanelPrefab;
    public float FlagTerritoryRadius { get; private set; } = 12f;

    protected override void OnStreamerStart()
    {
        _ = LoadRules();
    }

    private async System.Threading.Tasks.Task LoadRules()
    {
        try
        {
            AllianceBuildingRules rules = await ApiClient.Instance.Get<AllianceBuildingRules>("/alliance-buildings/config");
            if (rules?.flag != null && rules.flag.territoryRadius > 0f) FlagTerritoryRadius = rules.flag.territoryRadius;
        }
        catch (System.Exception exception)
        {
            Debug.LogWarning($"[AllianceBuildingManager] Rules fetch failed: {exception.Message}");
        }
    }

    public float TilesToWorld(float tiles)
    {
        if (WorldMapManager.Instance == null) return tiles;
        Vector3 origin = WorldMapManager.Instance.CoordToWorldPos(0f, 0f);
        Vector3 edge = WorldMapManager.Instance.CoordToWorldPos(tiles, 0f);
        return Vector3.Distance(origin, edge);
    }

    private void Awake()
    {
        if (Instance != null && Instance != this) { Destroy(gameObject); return; }
        Instance = this;
        if (GetComponent<FlagPlacer>() == null) gameObject.AddComponent<FlagPlacer>();
        if (GetComponent<MapLongPressHandler>() == null) gameObject.AddComponent<MapLongPressHandler>();
    }

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    protected override async Task<AllianceBuildingData[]> FetchInBounds(int minX, int minY, int maxX, int maxY)
    {
        string endpoint = $"/alliance-buildings?minX={minX}&minY={minY}&maxX={maxX}&maxY={maxY}";
        AllianceBuildingsResponse response = await ApiClient.Instance.Get<AllianceBuildingsResponse>(endpoint);
        return response?.buildings;
    }

    protected override string IdOf(AllianceBuildingData data) => data.id;

    protected override Vector2Int CoordOf(AllianceBuildingData data) => new Vector2Int(data.mapX, data.mapY);

    protected override void UpdateMarker(AllianceBuildingMarker marker, AllianceBuildingData data) => marker.ApplyData(data);

    protected override void SpawnMarker(AllianceBuildingData data)
    {
        if (flagPrefab == null || buildingLayer == null) return;

        Vector3 spawnPosition = WorldMapManager.Instance.CoordToWorldPos(data.mapX, data.mapY);
        GameObject buildingObject = Instantiate(flagPrefab, spawnPosition, Quaternion.identity, buildingLayer);
        AllianceBuildingMarker marker = buildingObject.GetComponent<AllianceBuildingMarker>();
        if (marker == null) marker = buildingObject.AddComponent<AllianceBuildingMarker>();
        marker.Init(data, BuildNameplate(buildingObject));
        MakeSelectable(buildingObject);

        RegisterMarker(data.id, marker, CoordOf(data));
    }

    public bool TryGetBuilding(string buildingId, out AllianceBuildingMarker marker) => TryGetMarker(buildingId, out marker);

    public void HandleBuildingPlaced(AllianceBuildingData data)
    {
        if (data == null) return;
        if (!IsInsideFetchedRect(data.mapX, data.mapY)) return;
        if (IsSpawned(data.id)) { HandleBuildingChanged(data); return; }
        SpawnMarker(data);
    }

    public void HandleBuildingChanged(AllianceBuildingData data)
    {
        if (data == null) return;
        if (TryGetMarker(data.id, out AllianceBuildingMarker marker)) marker.ApplyData(data);
        else if (IsInsideFetchedRect(data.mapX, data.mapY)) SpawnMarker(data);
    }

    public void HandleBuildingRemoved(string buildingId) => Despawn(buildingId);

    public enum PlacementVerdict { Valid, InsideTerritory, NotConnected }

    public PlacementVerdict JudgePlacement(Vector2Int coord)
    {
        foreach (AllianceBuildingMarker marker in SpawnedMarkerValues)
        {
            AllianceBuildingData data = marker != null ? marker.Data : null;
            if (data == null || data.territoryRadius <= 0f) continue;
            if (Mathf.Abs(data.mapX - coord.x) <= data.territoryRadius && Mathf.Abs(data.mapY - coord.y) <= data.territoryRadius)
                return PlacementVerdict.InsideTerritory;
        }
        return IsConnectedToTerritory(coord) ? PlacementVerdict.Valid : PlacementVerdict.NotConnected;
    }

    public void ShowBuildMenu(Vector2Int coord)
    {
        if (buildMenuPrefab == null)
        {
            Debug.LogWarning("[AllianceBuildingManager] Build menu not wired; run Tools/5KYears/Install Alliance Buildings with WorldMap open.");
            return;
        }
        BuildMenu.Current?.Close();
        GameObject menuObject = Instantiate(buildMenuPrefab);
        WorldSpacePanel worldPanel = menuObject.GetComponent<WorldSpacePanel>();
        if (worldPanel != null) worldPanel.PlaceAt(WorldMapManager.Instance.CoordToWorldPos(coord.x, coord.y));
        BuildMenu menu = menuObject.GetComponent<BuildMenu>();
        if (menu != null) menu.Show(coord);
    }

    public bool IsConnectedToTerritory(Vector2Int coord)
    {
        bool anyOwnBuilt = false;
        foreach (AllianceBuildingMarker marker in SpawnedMarkerValues)
        {
            AllianceBuildingData data = marker != null ? marker.Data : null;
            if (data == null || !data.IsBuilt || !data.IsOwnAlliance || data.territoryRadius <= 0f) continue;
            anyOwnBuilt = true;
            float reach = data.territoryRadius * 2f;
            if (Mathf.Abs(data.mapX - coord.x) <= reach && Mathf.Abs(data.mapY - coord.y) <= reach) return true;
        }
        return !anyOwnBuilt;
    }

    public void BeginPlacement(Vector2Int? startCoord = null, string buildingType = "flag")
    {
        FlagPlacer placer = GetComponent<FlagPlacer>();
        if (placer == null) placer = gameObject.AddComponent<FlagPlacer>();
        placer.Begin(flagPrefab, hudPanelSettings, bannerTree, startCoord, buildingType);
    }

    private AllianceBuildingNameplate BuildNameplate(GameObject buildingObject)
    {
        if (worldPanelSettings == null || nameplateTree == null) return null;

        GameObject panelObject = BuildWorldDocument(buildingObject, "Nameplate", nameplateTree, nameplateOffset, Pivot.BottomCenter);
        return panelObject.AddComponent<AllianceBuildingNameplate>();
    }

    private GameObject BuildWorldDocument(GameObject buildingObject, string name, VisualTreeAsset tree, Vector3 offset, Pivot pivot)
    {
        GameObject pivotObject = new GameObject($"{name}Pivot");
        pivotObject.transform.SetParent(buildingObject.transform, false);
        pivotObject.AddComponent<Billboard>();

        GameObject panelObject = new GameObject(name);
        panelObject.layer = LayerMask.NameToLayer("Ignore Raycast");
        panelObject.transform.SetParent(pivotObject.transform, false);
        panelObject.transform.localPosition = offset;

        UIDocument document = panelObject.AddComponent<UIDocument>();
        document.panelSettings = worldPanelSettings;
        document.visualTreeAsset = tree;
        document.worldSpaceSizeMode = UIDocument.WorldSpaceSizeMode.Dynamic;
        document.pivot = pivot;
        document.pivotReferenceSize = PivotReferenceSize.Layout;
        return panelObject;
    }

    private void MakeSelectable(GameObject buildingObject)
    {
        buildingObject.layer = LayerMask.NameToLayer("Selectable");

        if (buildingObject.GetComponentInChildren<Collider>() == null)
        {
            BoxCollider collider = buildingObject.AddComponent<BoxCollider>();
            collider.center = new Vector3(0f, fallbackColliderSize.y * 0.5f, 0f);
            collider.size = fallbackColliderSize;
        }

        AllianceBuildingSelectable selectable = buildingObject.GetComponent<AllianceBuildingSelectable>();
        if (selectable == null) selectable = buildingObject.AddComponent<AllianceBuildingSelectable>();

        SelectionRing ring = buildingObject.GetComponent<SelectionRing>();
        if (ring == null) ring = buildingObject.AddComponent<SelectionRing>();
        AllianceBuildingMarker marker = buildingObject.GetComponent<AllianceBuildingMarker>();
        if (marker != null)
        {
            marker.SetRing(ring);
            GameObject territoryObject = new GameObject("Territory");
            territoryObject.transform.SetParent(buildingObject.transform, false);
            marker.SetTerritory(territoryObject.AddComponent<AllianceTerritoryOverlay>());
        }

    }
}
