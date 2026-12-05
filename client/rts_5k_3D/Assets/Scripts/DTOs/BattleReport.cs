using System;
using System.Collections.Generic;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

public class BattleMailPosition
{
    [JsonProperty("x")] public float X { get; set; }
    [JsonProperty("y")] public float Y { get; set; }
}

public class BattleMailSkillRef
{
    [JsonProperty("skillId")] public string SkillId { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("level")] public int Level { get; set; }
}

public class BattleMailCommander
{
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("level")] public int Level { get; set; }
    [JsonProperty("iconKey")] public string IconKey { get; set; }
}

public class BattleMailBuff
{
    [JsonProperty("skill")] public BattleMailSkillRef Skill { get; set; }
    [JsonProperty("stat")] public string Stat { get; set; }
    [JsonProperty("percent")] public float Percent { get; set; }
}

public class BattleMailTroopGroup
{
    [JsonProperty("troopId")] public string TroopId { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("type")] public string Type { get; set; }
    [JsonProperty("startingHealthy")] public int StartingHealthy { get; set; }
    [JsonProperty("startingWounded")] public int StartingWounded { get; set; }
    [JsonProperty("healthyRemaining")] public int HealthyRemaining { get; set; }
    [JsonProperty("woundedRemaining")] public int WoundedRemaining { get; set; }
    [JsonProperty("dead")] public int Dead { get; set; }
}

public class BattleMailArmy
{
    [JsonProperty("armyId")] public string ArmyId { get; set; }
    [JsonProperty("marchId")] public string MarchId { get; set; }
    [JsonProperty("kingdomId")] public string KingdomId { get; set; }
    [JsonProperty("kingdomName")] public string KingdomName { get; set; }
    [JsonProperty("ownerName")] public string OwnerName { get; set; }
    [JsonProperty("allianceTag")] public string AllianceTag { get; set; }
    [JsonProperty("npcId")] public string NpcId { get; set; }
    [JsonProperty("npcName")] public string NpcName { get; set; }
    [JsonProperty("npcLevel")] public int? NpcLevel { get; set; }
    [JsonProperty("npcPortraitKey")] public string NpcPortraitKey { get; set; }
    [JsonProperty("position")] public BattleMailPosition Position { get; set; }
    [JsonProperty("won")] public bool Won { get; set; }
    [JsonProperty("commanders")] public List<BattleMailCommander> Commanders { get; set; } = new List<BattleMailCommander>();
    [JsonProperty("powerBefore")] public double PowerBefore { get; set; }
    [JsonProperty("powerAfter")] public double PowerAfter { get; set; }
    [JsonProperty("troops")] public int Troops { get; set; }
    [JsonProperty("healed")] public int Healed { get; set; }
    [JsonProperty("deaths")] public int Deaths { get; set; }
    [JsonProperty("wounded")] public int Wounded { get; set; }
    [JsonProperty("remaining")] public int Remaining { get; set; }
    [JsonProperty("kills")] public int Kills { get; set; }
    [JsonProperty("woundedDealt")] public int WoundedDealt { get; set; }
    [JsonProperty("troopGroups")] public List<BattleMailTroopGroup> TroopGroups { get; set; } = new List<BattleMailTroopGroup>();
    [JsonProperty("buffs")] public List<BattleMailBuff> Buffs { get; set; } = new List<BattleMailBuff>();

    public bool IsNpc => !string.IsNullOrEmpty(NpcId);

    public string DisplayName
    {
        get
        {
            if (IsNpc) return string.IsNullOrEmpty(NpcName) ? "Neutral Force" : NpcName;
            string name = string.IsNullOrEmpty(OwnerName) ? KingdomName : OwnerName;
            if (string.IsNullOrEmpty(name)) name = "Unknown";
            return string.IsNullOrEmpty(AllianceTag) ? name : $"[{AllianceTag}]{name}";
        }
    }

    public string LeadName
    {
        get
        {
            if (Commanders != null && Commanders.Count > 0) return Commanders[0].Name;
            return DisplayName;
        }
    }
}

public class BattleMailRewardItem
{
    [JsonProperty("key")] public string Key { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("description")] public string Description { get; set; }
    [JsonProperty("iconKey")] public string IconKey { get; set; }
    [JsonProperty("rarity")] public string Rarity { get; set; }
    [JsonProperty("quantity")] public int Quantity { get; set; }
}

public class BattleMailRewardResource
{
    [JsonProperty("resource")] public string Resource { get; set; }
    [JsonProperty("amount")] public long Amount { get; set; }
}

public class BattleMailRewards
{
    [JsonProperty("items")] public List<BattleMailRewardItem> Items { get; set; } = new List<BattleMailRewardItem>();
    [JsonProperty("resources")] public List<BattleMailRewardResource> Resources { get; set; } = new List<BattleMailRewardResource>();
}

public class BattleMailCommanderXp
{
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("gainedXp")] public int GainedXp { get; set; }
    [JsonProperty("levelBefore")] public int LevelBefore { get; set; }
    [JsonProperty("level")] public int Level { get; set; }
    [JsonProperty("leveledUp")] public bool LeveledUp { get; set; }
}

public class BattleMailReport
{
    public const string ReportKind = "battle_report";

    [JsonProperty("kind")] public string Kind { get; set; }
    [JsonProperty("battleId")] public string BattleId { get; set; }
    [JsonProperty("startedAt")] public DateTime? StartedAt { get; set; }
    [JsonProperty("endedAt")] public DateTime? EndedAt { get; set; }
    [JsonProperty("location")] public BattleMailPosition Location { get; set; }
    [JsonProperty("viewerArmyId")] public string ViewerArmyId { get; set; }
    [JsonProperty("opponentArmyIds")] public List<string> OpponentArmyIds { get; set; } = new List<string>();
    [JsonProperty("allyArmyIds")] public List<string> AllyArmyIds { get; set; } = new List<string>();
    [JsonProperty("armies")] public List<BattleMailArmy> Armies { get; set; } = new List<BattleMailArmy>();
    [JsonProperty("rewards")] public BattleMailRewards Rewards { get; set; } = new BattleMailRewards();
    [JsonProperty("commanderXp")] public List<BattleMailCommanderXp> CommanderXp { get; set; } = new List<BattleMailCommanderXp>();

    public static BattleMailReport From(MailDetailDto detail)
    {
        if (detail?.Payload == null) return null;
        if (!detail.Payload.TryGetValue("kind", out object kind) || kind as string != ReportKind) return null;
        if (!detail.Payload.ContainsKey("viewerArmyId")) return null;
        BattleMailReport report = JToken.FromObject(detail.Payload).ToObject<BattleMailReport>();
        if (report == null || string.IsNullOrEmpty(report.ViewerArmyId) || report.Army(report.ViewerArmyId) == null) return null;
        return report;
    }

    public BattleMailArmy Army(string armyId)
    {
        if (string.IsNullOrEmpty(armyId) || Armies == null) return null;
        return Armies.Find(army => army.ArmyId == armyId);
    }

    public BattleMailArmy Viewer => Army(ViewerArmyId);

    public DateTime? EndedAtUtc => EndedAt?.ToUniversalTime();
}
