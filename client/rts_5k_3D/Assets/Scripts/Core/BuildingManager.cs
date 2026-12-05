using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using Cysharp.Threading.Tasks;

public class BuildingManager : MonoBehaviour, ILoadable
{
    public static BuildingManager Instance { get; private set; }

    [Header("Catalog")]
    [SerializeField] private List<BuildingDefinition> catalog = new List<BuildingDefinition>();
    public IReadOnlyList<BuildingDefinition> Catalog => catalog;

    [Header("City bounds (centered on this object's position)")]
    [SerializeField] private Vector2 cityBoundsSize = new Vector2(60f, 60f);

    [Header("Misc")]
    [SerializeField] private GameObject buildingContainer;

    public CityData Data { get; private set; } = new CityData();
    private readonly Dictionary<string, BuildingTypeConfigDto> configsByType
        = new Dictionary<string, BuildingTypeConfigDto>();
    public IReadOnlyDictionary<string, BuildingTypeConfigDto> AllBuildingConfigs => configsByType;

    public bool IsLoaded { get; private set; }

    public Faction PlayerFaction =>
        AuthManager.Instance != null ? AuthManager.Instance.Faction : Faction.human;

    private readonly Dictionary<PlacedBuildingData, GameObject> spawned
        = new Dictionary<PlacedBuildingData, GameObject>();

    public Rect CityBounds
    {
        get
        {
            CityBoundsDto serverBounds = BuildingConfigService.Instance.CityBounds;
            if (serverBounds != null)
                return Rect.MinMaxRect(serverBounds.MinX, serverBounds.MinZ, serverBounds.MaxX, serverBounds.MaxZ);
            Vector3 c = transform.position;
            return new Rect(
                c.x - cityBoundsSize.x * 0.5f,
                c.z - cityBoundsSize.y * 0.5f,
                cityBoundsSize.x,
                cityBoundsSize.y);
        }
    }

    public bool FootprintOf(string buildingId, out Vector2 footprint, out float padding)
    {
        BuildingFootprintDto serverFootprint = BuildingConfigService.Instance.GetBuilding(buildingId)?.Footprint;
        if (serverFootprint != null)
        {
            footprint = new Vector2(serverFootprint.Width, serverFootprint.Depth);
            padding = serverFootprint.Padding;
            return true;
        }
        if (HasDefinition(buildingId))
        {
            BuildingDefinition definition = GetDefinition(buildingId);
            footprint = definition.Footprint;
            padding = definition.Padding;
            return true;
        }
        footprint = Vector2.zero;
        padding = 0f;
        return false;
    }

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;
    }

    public string LoadLabel => "Buildings";
    public float LoadWeight => 1f;

    public async UniTask LoadAsync(IProgress<float> progress)
    {
        await LoadFromServer();
        progress?.Report(1f);
    }

    public async UniTask LoadFromServer()
    {
        try
        {
            var configTask = BuildingConfigService.Instance.Load();
            var rows = await ApiClient.Instance.Get<ServerBuilding[]>("/buildings");
            var config = await configTask;

            configsByType.Clear();
            if (config?.Buildings != null)
                foreach (var b in config.Buildings)
                    configsByType[b.Type] = b;

            Data = new CityData();
            foreach (var row in rows)
            {
                Data.Buildings.Add(new PlacedBuildingData
                {
                    ServerId = row.Id,
                    BuildingId = row.Type,
                    Level = row.Level,
                    X = row.X,
                    Z = row.Z,
                    RotationStep = row.Rotation,
                    IsUpgrading = row.IsUpgrading,
                    UpgradeStartedAt = row.UpgradeStartedAt,
                    UpgradeFinishesAt = row.UpgradeFinishesAt,
                });
            }

            IsLoaded = true;
            RebuildAllVisuals();
            Debug.Log($"[BuildingManager] Loaded {configsByType.Count} building types " +
                      $"and {rows.Length} owned buildings from server");
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[BuildingManager] Failed to load buildings: {e.Message}");
        }
    }

    public bool HasDefinition(string buildingId)
    {
        foreach (var def in catalog)
            if (def != null && def.Id == buildingId)
                return true;
        return false;
    }

    public BuildingDefinition GetDefinition(string buildingId)
    {
        foreach (var def in catalog)
            if (def.Id == buildingId)
                return def;

        Debug.LogError($"[BuildingManager] Unknown building id '{buildingId}'");
        return null;
    }

    public int GetHighestLevel(string buildingType)
    {
        int max = 0;
        foreach (var b in Data.Buildings)
            if (b.BuildingId == buildingType && b.Level > max)
                max = b.Level;
        return max;
    }

    public bool IsUnlocked(string buildingId) => ConstructBlocker(buildingId) == null;

    public int OwnedCount(string buildingId)
    {
        int count = 0;
        foreach (var b in Data.Buildings)
            if (b.BuildingId == buildingId) count++;
        return count;
    }

    public string ConstructBlocker(string buildingId)
    {
        BuildingTypeConfigDto config = BuildingConfigService.Instance.GetBuilding(buildingId);
        if (config == null) return null;
        int owned = OwnedCount(buildingId);
        if (config.MaxCount.HasValue && owned >= config.MaxCount.Value) return "Max built";

        string unlock = UnmetRequirement(config.GetLevel(1)?.RequirementsToReach);
        if (unlock != null) return unlock;

        LevelRequirementsDto next = null;
        config.ConstructRequirements?.TryGetValue(owned + 1, out next);
        return UnmetRequirement(next);
    }

    private string UnmetRequirement(LevelRequirementsDto requirements)
    {
        if (requirements == null) return null;
        if (requirements.Buildings != null)
            foreach (var kv in requirements.Buildings)
                if (GetHighestLevel(kv.Key) < kv.Value)
                    return $"Needs {DisplayName(kv.Key)} {kv.Value}";
        if (requirements.BuildingCounts != null)
            foreach (BuildingCountRequirementDto counted in requirements.BuildingCounts)
            {
                int have = 0;
                foreach (var b in Data.Buildings)
                    if (b.BuildingId == counted.Type && b.Level >= counted.Level) have++;
                if (have < counted.Count)
                    return $"Needs {counted.Count}× {DisplayName(counted.Type)} {counted.Level}";
            }
        return null;
    }

    public static string DisplayName(string buildingId)
    {
        return BuildingConfigService.Instance.GetBuilding(buildingId)?.DisplayName ?? buildingId;
    }

    public static event System.Action<string> PlacementFailed;
    public static event System.Action BuildingsChanged;

    public bool TryGetEntry(KingdomBuilding building, out PlacedBuildingData entry)
    {
        entry = null;
        if (building == null) return false;
        foreach (var pair in spawned)
        {
            if (pair.Value != building.gameObject) continue;
            entry = pair.Key;
            return true;
        }
        return false;
    }

    public bool TryGetVisual(PlacedBuildingData entry, out GameObject visual)
    {
        visual = null;
        return entry != null && spawned.TryGetValue(entry, out visual);
    }

    public bool IsDecoration(string buildingId)
    {
        BuildingTypeConfigDto config = BuildingConfigService.Instance?.GetBuilding(buildingId);
        return config?.Categories != null && config.Categories.Contains("decoration");
    }

    public void MoveBuilding(PlacedBuildingData entry, float x, float z, int rotationStep)
    {
        if (entry == null || !IsValidPlacement(entry.BuildingId, x, z, rotationStep, entry)) return;

        float previousX = entry.X;
        float previousZ = entry.Z;
        int previousRotation = entry.RotationStep;
        entry.X = x;
        entry.Z = z;
        entry.RotationStep = rotationStep;
        PlaceVisual(entry);

        SendMoveToServer(entry, previousX, previousZ, previousRotation);
    }

    private async void SendMoveToServer(PlacedBuildingData entry, float previousX, float previousZ, int previousRotation)
    {
        try
        {
            MoveResponse response = await ApiClient.Instance.Post<MoveResponse>(
                "/buildings/move", new
                {
                    buildingId = entry.ServerId,
                    x = entry.X,
                    z = entry.Z,
                    rotationStep = entry.RotationStep,
                });
            entry.X = response.Building.X;
            entry.Z = response.Building.Z;
            entry.RotationStep = response.Building.Rotation;
            PlaceVisual(entry);
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[BuildingManager] Move rejected, rolling back: {e.Message}");
            entry.X = previousX;
            entry.Z = previousZ;
            entry.RotationStep = previousRotation;
            PlaceVisual(entry);
            PlacementFailed?.Invoke(e is ApiException api && !string.IsNullOrEmpty(api.ErrorCode) ? api.ErrorCode : "Could not move here.");
        }
    }

    private void PlaceVisual(PlacedBuildingData entry)
    {
        if (!spawned.TryGetValue(entry, out GameObject visual)) return;
        visual.transform.SetPositionAndRotation(entry.WorldPosition, Quaternion.Euler(0f, entry.RotationDegrees, 0f));
        Vector3 grounded = visual.transform.position;
        grounded.y += GroundOffset(visual);
        visual.transform.position = grounded;
        visual.name = $"{DisplayName(entry.BuildingId)} ({entry.X:0.#}, {entry.Z:0.#})";
        BuildingsChanged?.Invoke();
    }

    public async Task<string> RequestDemolish(PlacedBuildingData entry)
    {
        if (entry == null || string.IsNullOrEmpty(entry.ServerId)) return "BUILDING_NOT_FOUND";
        try
        {
            await ApiClient.Instance.Post<DemolishResponse>(
                "/buildings/demolish", new { buildingId = entry.ServerId });
            RemoveBuilding(entry);
            return null;
        }
        catch (ApiException e)
        {
            return string.IsNullOrEmpty(e.ErrorCode) ? "DEMOLISH_FAILED" : e.ErrorCode;
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[BuildingManager] Demolish failed: {e.Message}");
            return "DEMOLISH_FAILED";
        }
    }

    public async Task<string> RequestUpgrade(PlacedBuildingData entry)
    {
        if (entry == null || string.IsNullOrEmpty(entry.ServerId)) return "BUILDING_NOT_FOUND";
        try
        {
            var response = await ApiClient.Instance.Post<UpgradeResponse>(
                "/buildings/upgrade", new { buildingId = entry.ServerId });
            entry.IsUpgrading = true;
            entry.UpgradeStartedAt = ServerClock.UtcNow.ToString("o");
            entry.UpgradeFinishesAt = response.FinishesAt;
            StartCountdownIfUpgrading(entry);
            if (spawned.TryGetValue(entry, out var go)) go.GetComponent<KingdomBuilding>()?.NotifyChanged();
            return null;
        }
        catch (ApiException e)
        {
            return string.IsNullOrEmpty(e.ErrorCode) ? "UPGRADE_FAILED" : e.ErrorCode;
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[BuildingManager] Upgrade failed: {e.Message}");
            return "UPGRADE_FAILED";
        }
    }

    public float GridSize => BuildingConfigService.Instance != null ? BuildingConfigService.Instance.GridSize : PlacementRules.DefaultGridSize;

    public Vector2 SnapToGrid(string buildingId, float x, float z, int rotationStep)
    {
        if (!FootprintOf(buildingId, out Vector2 footprint, out float _)) return new Vector2(x, z);
        return PlacementRules.SnapToGrid(footprint, x, z, rotationStep, GridSize);
    }

    public PlacementFailure ValidatePlacement(string buildingId, float x, float z, int rotationStep,
                                              PlacedBuildingData ignore = null)
    {
        return PlacementRules.Validate(FootprintOf, Data, buildingId, x, z, rotationStep, CityBounds, ignore);
    }

    public bool IsValidPlacement(string buildingId, float x, float z, int rotationStep,
                                 PlacedBuildingData ignore = null)
    {
        return ValidatePlacement(buildingId, x, z, rotationStep, ignore) == PlacementFailure.None;
    }

    public PlacedBuildingData PlaceBuilding(string buildingId, float x, float z, int rotationStep)
    {
        if (!IsValidPlacement(buildingId, x, z, rotationStep))
            return null;

        var entry = new PlacedBuildingData
        {
            BuildingId = buildingId,
            X = x,
            Z = z,
            RotationStep = rotationStep,
            Level = 1
        };

        Data.Buildings.Add(entry);
        SpawnVisual(entry);

        SendPlaceToServer(entry);
        return entry;
    }

    private async void SendPlaceToServer(PlacedBuildingData entry)
    {
        try
        {
            var response = await ApiClient.Instance.Post<ConstructResponse>(
                "/buildings/construct", new
                {
                    type = entry.BuildingId,
                    x = entry.X,
                    z = entry.Z,
                    rotationStep = entry.RotationStep,
                });

            entry.ServerId = response.Building.Id;
            entry.Level = response.Building.Level;
            entry.IsUpgrading = response.Building.IsUpgrading;
            entry.UpgradeStartedAt = response.Building.UpgradeStartedAt;
            entry.UpgradeFinishesAt = response.Building.UpgradeFinishesAt;

            StartCountdownIfUpgrading(entry);

            Debug.Log($"[BuildingManager] Place confirmed: {entry.BuildingId} " +
                      $"id={entry.ServerId} ({entry.X:0.#}, {entry.Z:0.#})");
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[BuildingManager] Place rejected, rolling back: {e.Message}");
            RemoveBuilding(entry);
            PlacementFailed?.Invoke(e is ApiException api && !string.IsNullOrEmpty(api.ErrorCode) ? api.ErrorCode : "Could not build here.");
        }
    }

    public void RemoveBuilding(PlacedBuildingData entry)
    {
        if (!Data.Buildings.Remove(entry)) return;

        if (spawned.TryGetValue(entry, out var go))
        {
            Destroy(go);
            spawned.Remove(entry);
        }
        BuildingsChanged?.Invoke();
    }

    public void RebuildAllVisuals()
    {
        foreach (var go in spawned.Values)
            Destroy(go);
        spawned.Clear();

        foreach (var entry in Data.Buildings)
            SpawnVisual(entry);
    }

    private void SpawnVisual(PlacedBuildingData entry)
    {
        if (buildingContainer == null) return;

        var def = GetDefinition(entry.BuildingId);
        if (def == null) return;

        var prefab = def.GetPrefab(PlayerFaction);
        if (prefab == null)
        {
            Debug.LogError(
                $"[BuildingManager] No prefab for '{entry.BuildingId}' (faction {PlayerFaction})");
            return;
        }

        var go = Instantiate(
            prefab,
            entry.WorldPosition,
            Quaternion.Euler(0f, entry.RotationDegrees, 0f),
            buildingContainer.transform);

        var pos = go.transform.position;
        pos.y += GroundOffset(go);
        go.transform.position = pos;

        go.name = $"{def.DisplayName} ({entry.X:0.#}, {entry.Z:0.#})";
        spawned[entry] = go;

        KingdomBuilding kingdomBuilding = go.GetComponent<KingdomBuilding>();
        var config = BuildingConfigService.Instance.GetBuilding(entry.BuildingId);
        kingdomBuilding.InitializeUIElements(def, config, entry.Level);
        StartCountdownIfUpgrading(entry);
        BuildingsChanged?.Invoke();
    }

    private void StartCountdownIfUpgrading(PlacedBuildingData entry)
    {
        if (!entry.IsUpgrading || string.IsNullOrEmpty(entry.UpgradeFinishesAt))
            return;
        if (!spawned.TryGetValue(entry, out var go)) return;

        var timer = go.GetComponentInChildren<CountdownTimer>();
        if (timer == null) return;

        if (!System.DateTime.TryParse(
                entry.UpgradeFinishesAt,
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AdjustToUniversal,
                out var deadlineUtc))
        {
            Debug.LogWarning(
                $"[BuildingManager] Bad finishesAt '{entry.UpgradeFinishesAt}' on {entry.BuildingId}");
            return;
        }

        if (!System.DateTime.TryParse(
                entry.UpgradeStartedAt,
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AdjustToUniversal,
                out var startUtc))
        {
            startUtc = ServerClock.UtcNow;
        }

        timer.StartCountdown(startUtc, deadlineUtc);
    }

    public void OnBuildingCompleted(string serverId, int newLevel)
    {
        var entry = Data.Buildings.Find(b => b.ServerId == serverId);
        if (entry == null) return;

        entry.Level = newLevel;
        entry.IsUpgrading = false;
        entry.UpgradeStartedAt = null;
        entry.UpgradeFinishesAt = null;

        if (!spawned.TryGetValue(entry, out var go)) return;

        go.GetComponentInChildren<CountdownTimer>()?.StopCountdown();
        go.GetComponent<KingdomBuilding>()?.SetLevel(newLevel);

        Debug.Log($"[BuildingManager] {entry.BuildingId} completed → level {newLevel}");
    }

    public static float GroundOffset(GameObject go)
    {
        bool any = false;
        Bounds bounds = default;
        foreach (Renderer visible in go.GetComponentsInChildren<Renderer>())
        {
            if (!visible.enabled || visible.GetComponentInParent<Canvas>() != null) continue;
            if (!any)
            {
                bounds = visible.bounds;
                any = true;
            }
            else bounds.Encapsulate(visible.bounds);
        }
        if (!any) return 0f;

        return go.transform.position.y - bounds.min.y;
    }

    private void OnDrawGizmosSelected()
    {
        Gizmos.color = Color.cyan;
        Vector3 c = transform.position;
        Gizmos.DrawWireCube(
            new Vector3(c.x, 0.05f, c.z),
            new Vector3(cityBoundsSize.x, 0.1f, cityBoundsSize.y));
    }

    public void OnContentSceneChanged(string sceneName)
    {
        var container = GameObject.FindWithTag("BuildingsContainer");
        if (container == null) return;

        buildingContainer = container;

        if (IsLoaded) RebuildAllVisuals();
    }
}