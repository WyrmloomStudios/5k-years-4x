using Newtonsoft.Json;

public class ConstructResponse
{
    [JsonProperty("building")]
    public ServerBuilding Building { get; set; }

    [JsonProperty("finishesAt")]
    public string FinishesAt { get; set; }
}

public class ServerBuilding
{
    [JsonProperty("id")]
    public string Id { get; set; }

    [JsonProperty("type")]
    public string Type { get; set; }

    [JsonProperty("level")]
    public int Level { get; set; }

    [JsonProperty("x")]
    public float X { get; set; }

    [JsonProperty("z")]
    public float Z { get; set; }

    [JsonProperty("rotation")]
    public int Rotation { get; set; }

    [JsonProperty("isUpgrading")]
    public bool IsUpgrading { get; set; }

    [JsonProperty("upgradeStartedAt")]
    public string UpgradeStartedAt { get; set; }

    [JsonProperty("upgradeFinishesAt")]
    public string UpgradeFinishesAt { get; set; }
}

public class UpgradeResponse
{
    [JsonProperty("buildingId")] public string BuildingId { get; set; }
    [JsonProperty("buildingType")] public string BuildingType { get; set; }
    [JsonProperty("currentLevel")] public int CurrentLevel { get; set; }
    [JsonProperty("nextLevel")] public int NextLevel { get; set; }
    [JsonProperty("finishesAt")] public string FinishesAt { get; set; }
}

public class MoveResponse
{
    [JsonProperty("building")]
    public ServerBuilding Building { get; set; }
}

public class DemolishResponse
{
    [JsonProperty("buildingId")]
    public string BuildingId { get; set; }
}
