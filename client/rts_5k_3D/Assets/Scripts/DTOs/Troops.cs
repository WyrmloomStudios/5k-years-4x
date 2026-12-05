using Newtonsoft.Json;
using UnityEngine;

public class TroopsResponse
{
    [JsonProperty("troops")]
    public Troop[] Troops { get; set; }
}

public class Troop
{
    [JsonProperty("troopId")]
    public string TroopId { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("count")]
    public int Healthy { get; set; }

    [JsonProperty("woundedCount")]
    public int Wounded { get; set; }

    [JsonProperty("type")]
    public string Type { get; set; }

    [JsonProperty("troopType")]
    public string TroopType { get; set; }

    [JsonProperty("faction")]
    public string Faction { get; set; }

    [JsonProperty("tier")]
    public int Tier { get; set; }

    [JsonProperty("power")]
    public int Power { get; set; }

    public int Total => Healthy + Wounded;
    public int TotalPower => Healthy * Power;

    public void Add(int amount, bool isWounded)
    {
        if (amount <= 0) return;
        if (isWounded) Wounded += amount;
        else Healthy += amount;

    }

    public void Remove(int amount, bool isWounded)
    {
        if (amount <= 0) return;
        if (isWounded) Wounded = Mathf.Max(0, Wounded - amount);
        else Healthy = Mathf.Max(0, Healthy - amount);

    }
}
