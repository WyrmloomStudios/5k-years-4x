using System.Collections.Generic;
using Newtonsoft.Json;

public class CommanderTalentsResponse
{
    [JsonProperty("kingdomCommanderId")]
    public string KingdomCommanderId { get; set; }

    [JsonProperty("talentPoints")]
    public int TalentPoints { get; set; }

    [JsonProperty("spentPoints")]
    public int SpentPoints { get; set; }

    [JsonProperty("trees")]
    public List<TalentTree> Trees { get; set; }

    public int RemainingPoints => TalentPoints - SpentPoints;

    public TalentTree FindTree(string treeId)
    {
        if (Trees == null) return null;
        foreach (TalentTree tree in Trees)
            if (tree.TreeId == treeId) return tree;
        return null;
    }
}

public class TalentTree
{
    [JsonProperty("treeId")]
    public string TreeId { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("specialization")]
    public string Specialization { get; set; }

    [JsonProperty("iconKey")]
    public string IconKey { get; set; }

    [JsonProperty("displayOrder")]
    public int DisplayOrder { get; set; }

    [JsonProperty("spentInTree")]
    public int SpentInTree { get; set; }

    [JsonProperty("talents")]
    public List<Talent> Talents { get; set; }

    public Talent FindTalent(string talentId)
    {
        if (Talents == null) return null;
        foreach (Talent talent in Talents)
            if (talent.TalentId == talentId) return talent;
        return null;
    }
}

public class Talent
{
    [JsonProperty("talentId")]
    public string TalentId { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("iconKey")]
    public string IconKey { get; set; }

    [JsonProperty("descriptionTemplate")]
    public string DescriptionTemplate { get; set; }

    [JsonProperty("maxRank")]
    public int MaxRank { get; set; }

    [JsonProperty("gridRow")]
    public int GridRow { get; set; }

    [JsonProperty("gridColumn")]
    public int GridColumn { get; set; }

    [JsonProperty("requiresTalentId")]
    public string RequiresTalentId { get; set; }

    [JsonProperty("requiresPointsInTree")]
    public int RequiresPointsInTree { get; set; }

    [JsonProperty("effects")]
    public List<SkillEffect> Effects { get; set; }

    [JsonProperty("rank")]
    public int Rank { get; set; }

    [JsonProperty("grantedSkill")]
    public Skill GrantedSkill { get; set; }

    public bool IsMaxed => Rank >= MaxRank;
}

public static class TalentRules
{
    public static bool CanInvest(
        CommanderTalentsResponse talents,
        TalentTree tree,
        Talent talent)
    {
        if (talent.IsMaxed) return false;
        if (talents.RemainingPoints <= 0) return false;
        return IsUnlocked(tree, talent);
    }

    public static bool IsUnlocked(TalentTree tree, Talent talent)
    {
        if (tree.SpentInTree < talent.RequiresPointsInTree) return false;
        if (string.IsNullOrEmpty(talent.RequiresTalentId)) return true;

        Talent prerequisite = tree.FindTalent(talent.RequiresTalentId);
        return prerequisite != null && prerequisite.IsMaxed;
    }
}

public class TalentAllocationEntry
{
    [JsonProperty("talentId")]
    public string TalentId { get; set; }

    [JsonProperty("rank")]
    public int Rank { get; set; }
}
