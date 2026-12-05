using System.Collections.Generic;
using System.Threading.Tasks;

public class BuildingConfigService
{
    private static BuildingConfigService instance;
    public static BuildingConfigService Instance => instance ??= new BuildingConfigService();
    private BuildingConfigService() { }

    private BuildingConfigResponse config;
    private Task<BuildingConfigResponse> inFlight;
    private Dictionary<string, BuildingTypeConfigDto> byType;

    public bool IsLoaded => config != null;

    public async Task<BuildingConfigResponse> Load()
    {
        if (config != null) return config;

        inFlight ??= ApiClient.Instance.Get<BuildingConfigResponse>("/buildings/config");
        var result = await inFlight;

        config = result;
        byType = new Dictionary<string, BuildingTypeConfigDto>();
        if (config?.Buildings != null)
            foreach (var b in config.Buildings)
                byType[b.Type] = b;

        inFlight = null;
        return config;
    }

    public IReadOnlyList<BuildingTypeConfigDto> All => config?.Buildings ?? new List<BuildingTypeConfigDto>();

    public CityBoundsDto CityBounds => config?.CityBounds;
    public float GridSize => config != null && config.GridSize > 0f ? config.GridSize : PlacementRules.DefaultGridSize;

    public BuildingTypeConfigDto GetBuilding(string type)
        => byType != null && byType.TryGetValue(type, out var c) ? c : null;
}
