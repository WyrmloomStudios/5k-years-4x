using Newtonsoft.Json;

public class RecipeListResponse
{
    [JsonProperty("recipes")]
    public RecipeDto[] Recipes { get; set; }

    [JsonProperty("job")]
    public CraftingJobDto Job { get; set; }
}

public class RecipeDto
{
    [JsonProperty("key")] public string Key { get; set; }
    [JsonProperty("category")] public string Category { get; set; }
    [JsonProperty("seconds")] public float Seconds { get; set; }
    [JsonProperty("requirements")] public RecipeRequirementDto[] Requirements { get; set; }
    [JsonProperty("unlocked")] public bool Unlocked { get; set; }
    [JsonProperty("output")] public RecipeItemDto Output { get; set; }
    [JsonProperty("inputs")] public RecipeItemDto[] Inputs { get; set; }
    [JsonProperty("craftable")] public int Craftable { get; set; }

    public RecipeRequirementDto FirstUnmet()
    {
        if (Requirements == null) return null;
        foreach (RecipeRequirementDto requirement in Requirements)
            if (requirement != null && !requirement.Met) return requirement;
        return null;
    }
}

public class RecipeRequirementDto
{
    [JsonProperty("building")] public string Building { get; set; }
    [JsonProperty("label")] public string Label { get; set; }
    [JsonProperty("level")] public int Level { get; set; }
    [JsonProperty("have")] public int Have { get; set; }
    [JsonProperty("met")] public bool Met { get; set; }
}

public class RecipeItemDto
{
    [JsonProperty("itemId")] public string ItemId { get; set; }
    [JsonProperty("key")] public string Key { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("iconKey")] public string IconKey { get; set; }
    [JsonProperty("rarity")] public string Rarity { get; set; }
    [JsonProperty("quantity")] public int Quantity { get; set; }
    [JsonProperty("held")] public int Held { get; set; }
    [JsonProperty("minGrade")] public string MinGrade { get; set; }
    [JsonProperty("gradeLabel")] public string GradeLabel { get; set; }
    [JsonProperty("graded")] public bool Graded { get; set; }
}

public class CraftRequestDto
{
    [JsonProperty("recipeKey")] public string RecipeKey { get; set; }
    [JsonProperty("times")] public int Times { get; set; }
}

public class CraftResponse
{
    [JsonProperty("job")]
    public CraftingJobDto Job { get; set; }
}

public class CraftingJobDto
{
    [JsonProperty("id")] public string Id { get; set; }
    [JsonProperty("recipeKey")] public string RecipeKey { get; set; }
    [JsonProperty("times")] public int Times { get; set; }
    [JsonProperty("output")] public RecipeItemDto Output { get; set; }
    [JsonProperty("startedAt")] public string StartedAt { get; set; }
    [JsonProperty("finishesAt")] public string FinishesAt { get; set; }

    public long StartedAtEpochMs => ParseEpochMs(StartedAt);
    public long FinishesAtEpochMs => ParseEpochMs(FinishesAt);

    private static long ParseEpochMs(string iso)
    {
        if (string.IsNullOrEmpty(iso)) return 0;
        return System.DateTimeOffset.TryParse(iso, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out System.DateTimeOffset parsed)
            ? parsed.ToUnixTimeMilliseconds()
            : 0;
    }
}

[System.Serializable]
public class CraftingCompletedMessage
{
    public string jobId;
    public string recipeKey;
    public string itemId;
    public string name;
    public string iconKey;
    public string rarity;
    public int quantity;
}
