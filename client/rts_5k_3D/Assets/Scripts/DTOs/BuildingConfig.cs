using System.Collections.Generic;
using Newtonsoft.Json;

public class BuildingConfigResponse
{
    [JsonProperty("maxLevel")]
    public int MaxLevel { get; set; }

    [JsonProperty("baseProduction")]
    public ProductionRatesDto BaseProduction { get; set; }

    [JsonProperty("gridSize")]
    public float GridSize { get; set; }

    [JsonProperty("cityBounds")]
    public CityBoundsDto CityBounds { get; set; }

    [JsonProperty("buildings")]
    public List<BuildingTypeConfigDto> Buildings { get; set; }
}

public class CityBoundsDto
{
    [JsonProperty("minX")]
    public float MinX { get; set; }

    [JsonProperty("maxX")]
    public float MaxX { get; set; }

    [JsonProperty("minZ")]
    public float MinZ { get; set; }

    [JsonProperty("maxZ")]
    public float MaxZ { get; set; }
}

public class BuildingFootprintDto
{
    [JsonProperty("width")]
    public float Width { get; set; }

    [JsonProperty("depth")]
    public float Depth { get; set; }

    [JsonProperty("padding")]
    public float Padding { get; set; }
}

public class BuildingTypeConfigDto
{
    [JsonProperty("type")]
    public string Type { get; set; }

    [JsonProperty("displayName")]
    public string DisplayName { get; set; }

    [JsonProperty("categories")]
    public List<string> Categories { get; set; }

    [JsonProperty("maxLevel")]
    public int MaxLevel { get; set; }

    [JsonProperty("maxCount")]
    public int? MaxCount { get; set; }

    [JsonProperty("footprint")]
    public BuildingFootprintDto Footprint { get; set; }

    [JsonProperty("constructCost")]
    public UpgradeCostDto ConstructCost { get; set; }

    [JsonProperty("constructRequirements")]
    public Dictionary<int, LevelRequirementsDto> ConstructRequirements { get; set; }

    [JsonProperty("levels")]
    public List<BuildingLevelConfigDto> Levels { get; set; }

    public BuildingLevelConfigDto GetLevel(int level)
    {
        if (Levels == null) return null;
        int i = level - 1;
        return (i >= 0 && i < Levels.Count) ? Levels[i] : null;
    }
}

public class BuildingLevelConfigDto
{
    [JsonProperty("level")]
    public int Level { get; set; }

    [JsonProperty("production")]
    public ProductionRatesDto Production { get; set; }

    [JsonProperty("costToReach")]
    public UpgradeCostDto CostToReach { get; set; }

    [JsonProperty("requirementsToReach")]
    public LevelRequirementsDto RequirementsToReach { get; set; }
}

public class ProductionRatesDto
{
    [JsonProperty("foodPerHour")] public int FoodPerHour { get; set; }
    [JsonProperty("woodPerHour")] public int WoodPerHour { get; set; }
    [JsonProperty("stonePerHour")] public int StonePerHour { get; set; }
    [JsonProperty("ironPerHour")] public int IronPerHour { get; set; }
    [JsonProperty("goldPerHour")] public int GoldPerHour { get; set; }
}

public class UpgradeCostDto
{
    [JsonProperty("food")] public int Food { get; set; }
    [JsonProperty("wood")] public int Wood { get; set; }
    [JsonProperty("stone")] public int Stone { get; set; }
    [JsonProperty("gold")] public int Gold { get; set; }
    [JsonProperty("iron")] public int Iron { get; set; }
    [JsonProperty("durationSeconds")] public int DurationSeconds { get; set; }
}

public class LevelRequirementsDto
{
    [JsonProperty("buildings")]
    public Dictionary<string, int> Buildings { get; set; }

    [JsonProperty("buildingCounts")]
    public List<BuildingCountRequirementDto> BuildingCounts { get; set; }

    [JsonProperty("playerLevel")]
    public int? PlayerLevel { get; set; }
}

public class BuildingCountRequirementDto
{
    [JsonProperty("type")] public string Type { get; set; }
    [JsonProperty("level")] public int Level { get; set; }
    [JsonProperty("count")] public int Count { get; set; }
}

public readonly struct StatChange
{
    public static readonly string[] ResourceIds = { "food", "wood", "stone", "iron", "gold" };

    public readonly string ResourceId;
    public readonly int From;
    public readonly int To;

    public StatChange(string resourceId, int from, int to)
    {
        ResourceId = resourceId;
        From = from;
        To = to;
    }

    public int Delta => To - From;
}

public static class ProductionRatesExtensions
{
    public static int Get(this ProductionRatesDto rates, string resourceId)
    {
        switch (resourceId)
        {
            case "food": return rates.FoodPerHour;
            case "wood": return rates.WoodPerHour;
            case "stone": return rates.StonePerHour;
            case "iron": return rates.IronPerHour;
            case "gold": return rates.GoldPerHour;
            default: return 0;
        }
    }
}
