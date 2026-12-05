using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class BattleReportView : MonoBehaviour
{
    private const string FriendColor = "#7BD88F";
    private const string FoeColor = "#FF6B6B";
    private const string SkillColor = "#E8C46B";
    private const string MutedColor = "#9AA3AD";

    [Header("Pages")]
    [SerializeField] private GameObject summaryRoot;
    [SerializeField] private GameObject backBar;
    [SerializeField] private Button backButton;

    [Header("Header")]
    [SerializeField] private TextMeshProUGUI resultText;
    [SerializeField] private TextMeshProUGUI timeText;
    [SerializeField] private TextMeshProUGUI locationText;

    [Header("Columns")]
    [SerializeField] private BattleReportArmyColumn ownColumn;
    [SerializeField] private BattleReportArmyColumn otherColumn;

    [Header("Other army pager")]
    [SerializeField] private GameObject pagerRoot;
    [SerializeField] private Button previousButton;
    [SerializeField] private Button nextButton;
    [SerializeField] private TextMeshProUGUI pageText;

    [Header("Rewards")]
    [SerializeField] private GameObject rewardsRoot;
    [SerializeField] private TextMeshProUGUI rewardXpText;
    [SerializeField] private Transform rewardItemsRow;
    [SerializeField] private GameObject rewardItemTemplate;
    [SerializeField] private TextMeshProUGUI rewardDetailsText;

    [Header("Actions")]
    [SerializeField] private Button battleLogButton;
    [SerializeField] private Button troopBuffsButton;

    public event Action<string> TextPageRequested;
    public event Action SummaryRequested;

    private BattleMailReport report;
    private string battleLog;
    private readonly List<string> otherArmyIds = new List<string>();
    private int otherIndex;

    private void Awake()
    {
        backButton.onClick.AddListener(ShowSummary);
        previousButton.onClick.AddListener(() => Flip(-1));
        nextButton.onClick.AddListener(() => Flip(1));
        battleLogButton.onClick.AddListener(() => ShowTextPage(battleLog));
        troopBuffsButton.onClick.AddListener(() => ShowTextPage(BuildBuffsPage()));
        ownColumn.TroopDetailRequested += ShowTroopDetail;
        otherColumn.TroopDetailRequested += ShowTroopDetail;
    }

    public void Show(BattleMailReport shownReport, string log)
    {
        report = shownReport;
        battleLog = string.IsNullOrEmpty(log) ? "" : log;
        otherArmyIds.Clear();
        otherArmyIds.AddRange(shownReport.OpponentArmyIds ?? new List<string>());
        otherArmyIds.AddRange(shownReport.AllyArmyIds ?? new List<string>());
        otherArmyIds.RemoveAll(armyId => shownReport.Army(armyId) == null);
        otherIndex = 0;

        gameObject.SetActive(true);
        BindHeader();
        BindRewards();
        ownColumn.Bind(shownReport.Viewer, false);
        BindOtherColumn();
        ShowSummary();
        ScrollSummaryToTop();
    }

    private void ScrollSummaryToTop()
    {
        ScrollRect scroll = summaryRoot.GetComponent<ScrollRect>();
        if (scroll == null) return;
        if (scroll.content != null) LayoutRebuilder.ForceRebuildLayoutImmediate(scroll.content);
        scroll.verticalNormalizedPosition = 1f;
    }

    public void Hide()
    {
        report = null;
        gameObject.SetActive(false);
    }

    private void BindHeader()
    {
        BattleMailArmy viewer = report.Viewer;
        resultText.text = viewer.Won
            ? $"<color={FriendColor}>Victory</color>"
            : $"<color={FoeColor}>Defeat</color>";
        DateTime? endedAt = report.EndedAtUtc;
        timeText.text = endedAt.HasValue
            ? "UTC " + endedAt.Value.ToString("MM/dd HH:mm", CultureInfo.InvariantCulture)
            : "";
        locationText.text = report.Location != null
            ? $"X:{Mathf.RoundToInt(report.Location.X)} Y:{Mathf.RoundToInt(report.Location.Y)}"
            : "";
    }

    private readonly List<GameObject> rewardChips = new List<GameObject>();

    private void BindRewards()
    {
        if (rewardsRoot == null) return;
        if (rewardXpText == null || rewardItemsRow == null || rewardItemTemplate == null || rewardDetailsText == null)
        {
            Debug.LogWarning("[BattleReportView] Rewards section is not fully wired; run Tools/5KYears/Install Battle Report View.");
            rewardsRoot.SetActive(false);
            return;
        }
        foreach (GameObject chip in rewardChips)
            if (chip != null) Destroy(chip);
        rewardChips.Clear();
        rewardItemTemplate.SetActive(false);

        List<BattleMailRewardItem> items = report.Rewards?.Items ?? new List<BattleMailRewardItem>();
        foreach (BattleMailRewardItem item in items)
        {
            GameObject chip = Instantiate(rewardItemTemplate, rewardItemsRow);
            chip.SetActive(true);
            Image background = chip.GetComponent<Image>();
            UIUtils.ApplyRarityBackground(background, item.Rarity);
            chip.GetComponentInChildren<TextMeshProUGUI>().text = $"x{BattleReportArmyColumn.Count(item.Quantity)}";
            Button chipButton = chip.GetComponent<Button>();
            if (chipButton != null)
            {
                TooltipData tooltip = new TooltipData(item.Name, string.IsNullOrEmpty(item.Description) ? $"x{BattleReportArmyColumn.Count(item.Quantity)}" : item.Description);
                chipButton.onClick.AddListener(() => Tooltip.Instance?.Show(tooltip, UIUtils.GetPointerPosition(), chip, true));
            }
            Image icon = chip.transform.Find("Icon")?.GetComponent<Image>();
            if (icon != null && !string.IsNullOrEmpty(item.IconKey))
            {
                icon.enabled = false;
                AddressableLoader.For(chip).LoadSprite(item.IconKey, sprite =>
                {
                    if (icon == null) return;
                    icon.sprite = sprite;
                    icon.enabled = sprite != null;
                }, "icon");
            }
            rewardChips.Add(chip);
        }
        rewardItemsRow.gameObject.SetActive(items.Count > 0);

        StringBuilder xp = new StringBuilder();
        foreach (BattleMailCommanderXp award in report.CommanderXp ?? new List<BattleMailCommanderXp>())
        {
            string level = award.LeveledUp
                ? $"  <color={FriendColor}>Lvl. {award.LevelBefore} \u2192 {award.Level}</color>"
                : $"  <color={MutedColor}>Lvl. {award.Level}</color>";
            xp.AppendLine($"{award.Name} <color={SkillColor}>+{award.GainedXp:N0} XP</color>{level}");
        }
        if ((report.CommanderXp == null || report.CommanderXp.Count == 0) && LostCommanderXpToSurvivingNpc())
            xp.AppendLine($"<color={MutedColor}>No commander XP: NPCs only give XP once they are defeated.</color>");
        rewardXpText.text = xp.ToString().TrimEnd();
        rewardXpText.gameObject.SetActive(xp.Length > 0);

        StringBuilder details = new StringBuilder();
        foreach (BattleMailRewardResource resource in report.Rewards?.Resources ?? new List<BattleMailRewardResource>())
            details.AppendLine($"Plundered <color={SkillColor}>{resource.Amount:N0}</color> {StatLabel(resource.Resource)}");
        rewardDetailsText.text = details.ToString().TrimEnd();
        rewardDetailsText.gameObject.SetActive(details.Length > 0);
        rewardsRoot.SetActive(xp.Length > 0 || items.Count > 0 || details.Length > 0);
    }

    private bool LostCommanderXpToSurvivingNpc()
    {
        BattleMailArmy viewer = report.Viewer;
        if (viewer == null || viewer.Commanders == null || viewer.Commanders.Count == 0) return false;
        foreach (string armyId in report.OpponentArmyIds ?? new List<string>())
        {
            BattleMailArmy opponent = report.Army(armyId);
            if (opponent != null && opponent.IsNpc && opponent.Won) return true;
        }
        return false;
    }

    private void BindOtherColumn()
    {
        bool hasOthers = otherArmyIds.Count > 0;
        pagerRoot.SetActive(otherArmyIds.Count > 1);
        if (!hasOthers)
        {
            otherColumn.Bind(null, true);
            return;
        }
        string armyId = otherArmyIds[otherIndex];
        bool hostile = IsOpponent(armyId);
        otherColumn.Bind(report.Army(armyId), hostile);
        string side = hostile ? "Enemy" : "Ally";
        pageText.text = $"{side} {otherIndex + 1}/{otherArmyIds.Count}";
    }

    private void Flip(int step)
    {
        if (otherArmyIds.Count == 0) return;
        otherIndex = (otherIndex + step + otherArmyIds.Count) % otherArmyIds.Count;
        BindOtherColumn();
    }

    private bool IsOpponent(string armyId) =>
        report.OpponentArmyIds != null && report.OpponentArmyIds.Contains(armyId);

    private void ShowSummary()
    {
        summaryRoot.SetActive(true);
        backBar.SetActive(false);
        SummaryRequested?.Invoke();
    }

    private void ShowTextPage(string text)
    {
        summaryRoot.SetActive(false);
        backBar.SetActive(true);
        TextPageRequested?.Invoke(text);
    }

    private void ShowTroopDetail(BattleMailArmy army) => ShowTextPage(BuildTroopPage(army));

    private string PaintedName(BattleMailArmy army)
    {
        string color = army.ArmyId == report.ViewerArmyId || !IsOpponent(army.ArmyId) ? FriendColor : FoeColor;
        return $"<color={color}><b>{army.DisplayName}</b></color>";
    }

    private string BuildTroopPage(BattleMailArmy army)
    {
        StringBuilder page = new StringBuilder();
        page.AppendLine(PaintedName(army));
        if (army.TroopGroups == null || army.TroopGroups.Count == 0)
        {
            page.AppendLine($"<color={MutedColor}>No troops recorded.</color>");
            return page.ToString();
        }
        foreach (BattleMailTroopGroup group in army.TroopGroups)
        {
            page.AppendLine();
            page.AppendLine($"<b>{group.Name}</b>");
            page.AppendLine($"  Troops {BattleReportArmyColumn.Count(group.StartingHealthy)}");
            if (group.StartingWounded > 0)
                page.AppendLine($"  Wounded before battle {BattleReportArmyColumn.Count(group.StartingWounded)}");
            page.AppendLine($"  Dead <color={FoeColor}>{BattleReportArmyColumn.Count(group.Dead)}</color>");
            page.AppendLine($"  Wounded after battle <color={FoeColor}>{BattleReportArmyColumn.Count(group.WoundedRemaining)}</color>");
            page.AppendLine($"  Remaining {BattleReportArmyColumn.Count(group.HealthyRemaining)}");
        }
        return page.ToString();
    }

    private string BuildBuffsPage()
    {
        StringBuilder page = new StringBuilder();
        List<BattleMailArmy> armies = new List<BattleMailArmy> { report.Viewer };
        foreach (string armyId in otherArmyIds) armies.Add(report.Army(armyId));

        foreach (BattleMailArmy army in armies)
        {
            if (page.Length > 0) page.AppendLine();
            page.AppendLine(PaintedName(army));
            if (army.Buffs == null || army.Buffs.Count == 0)
            {
                page.AppendLine($"  <color={MutedColor}>No troop buffs</color>");
                continue;
            }
            foreach (BattleMailBuff buff in army.Buffs)
                page.AppendLine($"  {SkillLink(buff.Skill)} {StatLabel(buff.Stat)} {Percent(buff.Percent)}");
        }
        return page.ToString();
    }

    private static string SkillLink(BattleMailSkillRef skill)
    {
        if (skill == null) return "";
        return $"<link=\"skill:{skill.SkillId}:{skill.Level}\"><color={SkillColor}>[{skill.Name}]</color></link>";
    }

    private static string Percent(float percent)
    {
        string sign = percent > 0 ? "+" : "";
        return sign + percent.ToString("0.#", CultureInfo.InvariantCulture) + "%";
    }

    public static string StatLabel(string stat)
    {
        if (string.IsNullOrEmpty(stat)) return "";
        string spaced = Regex.Replace(stat.Replace('_', ' '), "([a-z])([A-Z])", "$1 $2");
        return CultureInfo.InvariantCulture.TextInfo.ToTitleCase(spaced);
    }
}
