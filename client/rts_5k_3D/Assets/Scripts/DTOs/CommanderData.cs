using System.Collections.Generic;
using Newtonsoft.Json;
using UnityEngine;

public class CommanderResponse
{
    [JsonProperty("commanders")]
    public Commander[] Commanders { get; set; }
}

public class CommanderConfigResponse
{
    [JsonProperty("maxLevel")]
    public int MaxLevel { get; set; }

    [JsonProperty("maxStars")]
    public int MaxStars { get; set; }

    [JsonProperty("piecesPerStar")]
    public int PiecesPerStar { get; set; }

    [JsonProperty("maxStarCount")]
    public int MaxStarCount { get; set; }

    [JsonProperty("statGrowthPerLevel")]
    public float StatGrowthPerLevel { get; set; }

    [JsonProperty("maxCustomSkillSlots")]
    public int MaxCustomSkillSlots { get; set; }

    [JsonProperty("statBonusPerStarPiece")]
    public int StatBonusPerStarPiece { get; set; }

    [JsonProperty("starPieceCosts")]
    public int[] StarPieceCosts { get; set; }

    [JsonProperty("xpPerLevel")]
    public int[] XpPerLevel { get; set; }

    [JsonProperty("talentPointsPerLevel")]
    public int TalentPointsPerLevel { get; set; }

    [JsonProperty("talentPointsPerStar")]
    public int TalentPointsPerStar { get; set; }

    [JsonProperty("maxTalentPoints")]
    public int MaxTalentPoints { get; set; }

    public int XpToNextLevel(int level)
    {
        if (XpPerLevel == null || level < 1 || level > XpPerLevel.Length) return 0;
        return XpPerLevel[level - 1];
    }
}

public class CommanderProgressMessage
{
    [JsonProperty("kingdomCommanderId")]
    public string KingdomCommanderId { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("level")]
    public int Level { get; set; }

    [JsonProperty("levelBefore")]
    public int LevelBefore { get; set; }

    [JsonProperty("experience")]
    public int Experience { get; set; }

    [JsonProperty("gainedXp")]
    public int GainedXp { get; set; }

    [JsonProperty("leveledUp")]
    public bool LeveledUp { get; set; }
}

public class CommanderMedalCosts
{
    [JsonProperty("commanderId")]
    public string CommanderId { get; set; }

    [JsonProperty("unlocked")]
    public bool Unlocked { get; set; }

    [JsonProperty("starCount")]
    public int StarCount { get; set; }

    [JsonProperty("hasMedal")]
    public bool HasMedal { get; set; }

    [JsonProperty("starPreview")]
    public Dictionary<string, StatPreview> StarPreview { get; set; }

    [JsonProperty("medal")]
    public CommanderMedal Medal { get; set; }

    public bool CanAffordUnlock => HasMedal && Medal != null && !Unlocked && Medal.Owned >= Medal.UnlockCost;

    public bool IsMaxStars => Unlocked && HasMedal && Medal != null && Medal.NextStarPieceCost == null;

    public bool CanAffordStar => HasMedal && Medal?.NextStarPieceCost != null && Medal.Owned >= Medal.NextStarPieceCost.Value;
}

public class StatPreview
{
    [JsonProperty("current")]
    public int Current { get; set; }

    [JsonProperty("next")]
    public int Next { get; set; }
}

public class CommanderMedal
{
    [JsonProperty("itemId")]
    public string ItemId { get; set; }

    [JsonProperty("key")]
    public string Key { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("iconKey")]
    public string IconKey { get; set; }

    [JsonProperty("rarity")]
    public string Rarity { get; set; }

    [JsonProperty("owned")]
    public int Owned { get; set; }

    [JsonProperty("unlockCost")]
    public int UnlockCost { get; set; }

    [JsonProperty("nextStarPieceCost")]
    public int? NextStarPieceCost { get; set; }
}

public class UnlockCommanderResponse
{
    [JsonProperty("commander")]
    public KingdomCommander Commander { get; set; }
}

public class KingdomCommanderResponse
{
    [JsonProperty("commanders")]
    public KingdomCommander[] Commanders { get; set; }
}

public class KingdomCommander : Commander
{
    [JsonProperty("id")]
    public string Id { get; set; }

    [JsonProperty("kingdomId")]
    public string KingdomId { get; set; }

    [JsonProperty("level")]
    public int Level { get; set; }

    [JsonProperty("rank")]
    public int Rank { get; set; }

    [JsonProperty("experience")]
    public int Experience { get; set; }

    [JsonProperty("nativeSkills")]
    public new KingdomCommanderSkill[] NativeSkills { get; set; }

    [JsonProperty("customSkills")]
    public KingdomCommanderSkill[] CustomSkills { get; set; }

    [JsonProperty("talentPoints")]
    public int TalentPoints { get; set; }

    [JsonProperty("spentTalentPoints")]
    public int SpentTalentPoints { get; set; }

    [JsonProperty("gearAttributes")]
    public Dictionary<string, float> GearAttributes { get; set; }

    [JsonProperty("equipment")]
    public EquippedGear[] Equipment { get; set; }

    public int UnspentTalentPoints => Mathf.Max(0, TalentPoints - SpentTalentPoints);

    public Sprite GetCommanderPortrait() => commanderPortraitSprite;
    public void SetCommanderPortrait(Sprite commanderPortraitSprite) => this.commanderPortraitSprite = commanderPortraitSprite;
    public Sprite GetCommanderSplash() => commanderSplashSprite;
    public void SetCommanderSplash(Sprite commanderSplashSprite) => this.commanderSplashSprite = commanderSplashSprite;

    private Sprite commanderSplashSprite;
    private Sprite commanderPortraitSprite;
}

public class Commander
{
    [JsonProperty("commanderId")]
    public string CommanderId { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("title")]
    public string Title { get; set; }

    [JsonProperty("type")]
    public string[] Type { get; set; }

    [JsonProperty("hexIconKey")]
    public string HexIconKey { get; set; }

    [JsonProperty("hexLockedKey")]
    public string HexLockedKey { get; set; }

    [JsonProperty("backgroundIllustrationKey")]
    public string BackgroundIllustrationKey { get; set; }

    [JsonProperty("marchIconKey")]
    public string MarchIconKey { get; set; }

    [JsonProperty("selectionCardKey")]
    public string SelectionCardKey { get; set; }

    [JsonProperty("specializations")]
    public string[] Specializations { get; set; }

    [JsonProperty("rarity")]
    public string Rarity { get; set; }

    [JsonProperty("strength")]
    public int Strength { get; set; }

    [JsonProperty("dexterity")]
    public int Dexterity { get; set; }

    [JsonProperty("intelligence")]
    public int Intelligence { get; set; }

    [JsonProperty("leadership")]
    public int Leadership { get; set; }

    [JsonProperty("siege")]
    public int Siege { get; set; }

    [JsonProperty("agility")]
    public int Agility { get; set; }

    [JsonProperty("starCount")]
    public int StarCount { get; set; }

    [JsonProperty("nativeSkills")]
    public Skill[] NativeSkills { get; set; }
    
    [JsonProperty("power")]
    public int Power { get; set; }

    [JsonProperty("marchSpeedMultiplier")]
    public float MarchSpeedMultiplier { get; set; }

    public Dictionary<string, float> GetAttributeValues()
    {
        return new Dictionary<string, float>
        {
            { "strength", Strength },
            { "dexterity", Dexterity },
            { "intelligence", Intelligence },
            { "leadership", Leadership },
            { "siege", Siege },
        };
    }
}