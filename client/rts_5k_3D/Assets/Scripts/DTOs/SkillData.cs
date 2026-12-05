using System.Collections.Generic;
using Newtonsoft.Json;

public class Skill
{
    [JsonProperty("skillId")]
    public string SkillId { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("type")]
    public string Type { get; set; }

    [JsonProperty("iconKey")]
    public string IconKey { get; set; }

    [JsonProperty("descriptionTemplate")]
    public string DescriptionTemplate { get; set; }

    [JsonProperty("effects")]
    public List<SkillEffect> Effects { get; set; }

    [JsonProperty("targetType")]
    public string TargetType { get; set; }

    [JsonProperty("rageRequirement")]
    public int RageRequirement { get; set; }

    [JsonProperty("slotType")]
    public string SlotType { get; set; }
}

public class SkillEffect
{
    [JsonProperty("kind")]
    public string Kind { get; set; }

    [JsonProperty("amount")]
    public ValueFormula Amount { get; set; }

    [JsonProperty("stat")]
    public string Stat { get; set; }

    [JsonProperty("fromStat")]
    public string FromStat { get; set; }

    [JsonProperty("fromAmount")]
    public ValueFormula FromAmount { get; set; }

    [JsonProperty("status")]
    public string Status { get; set; }

    [JsonProperty("scope")]
    public string Scope { get; set; }

    [JsonProperty("chance")]
    public ValueFormula Chance { get; set; }

    [JsonProperty("tick")]
    public ValueFormula Tick { get; set; }

    [JsonProperty("duration")]
    public ValueFormula Duration { get; set; }

    [JsonProperty("healthThreshold")]
    public ValueFormula HealthThreshold { get; set; }

    [JsonProperty("healPriority")]
    public string HealPriority { get; set; }

    [JsonProperty("triggers")]
    public List<string> Triggers { get; set; }

    [JsonProperty("requiresStatuses")]
    public List<string> RequiresStatuses { get; set; }

    [JsonProperty("requiresTargets")]
    public List<string> RequiresTargets { get; set; }

    [JsonProperty("targets")]
    public ValueFormula Targets { get; set; }

    public ValueFormula Field(string field)
    {
        switch (field)
        {
            case "amount": return Amount;
            case "fromAmount": return FromAmount;
            case "chance": return Chance;
            case "tick": return Tick;
            case "duration": return Duration;
            case "healthThreshold": return HealthThreshold;
            case "targets": return Targets;
            default: return null;
        }
    }
}

public class ValueFormula
{
    [JsonProperty("curve")]
    public LevelCurve Curve { get; set; }

    [JsonProperty("attributes")]
    public List<AttributeScaling> Attributes { get; set; }
}

public class LevelCurve
{
    [JsonProperty("type")]
    public string Type { get; set; }

    [JsonProperty("base")]
    public float Base { get; set; }

    [JsonProperty("step")]
    public float Step { get; set; }

    [JsonProperty("factor")]
    public float Factor { get; set; }

    [JsonProperty("values")]
    public List<float> Values { get; set; }
}

public class AttributeScaling
{
    [JsonProperty("attribute")]
    public string Attribute { get; set; }

    [JsonProperty("coefficient")]
    public float Coefficient { get; set; }
}

public class KingdomCommanderSkill : Skill
{
    [JsonProperty("id")]
    public string Id { get; set; }

    [JsonProperty("kingdomCommanderId")]
    public string KingdomCommanderId { get; set; }

    [JsonProperty("slotNumber")]
    public int SlotNumber { get; set; }

    [JsonProperty("level")]
    public int Level { get; set; }
}
