using Newtonsoft.Json;

public class HeraldryOptionDto
{
    [JsonProperty("key")] public string Key { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("layer")] public string Layer { get; set; }
    [JsonProperty("spriteKey")] public string SpriteKey { get; set; }
    [JsonProperty("sortOrder")] public int SortOrder { get; set; }
}

public class HeraldryOptionsResponse
{
    [JsonProperty("options")] public HeraldryOptionDto[] Options { get; set; }
}
