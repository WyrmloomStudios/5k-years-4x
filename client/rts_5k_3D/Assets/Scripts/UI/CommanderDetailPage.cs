using UnityEngine;
using TMPro;
using Cysharp.Threading.Tasks;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine.ResourceManagement.AsyncOperations;
using UnityEngine.UI;
using Newtonsoft.Json;

[System.Serializable]
public class StatIcon
{
    public string StatKey;
    public Sprite Icon;
}

public class CommanderDetailPage : MonoBehaviour
{

    [Header("Prefabs")]
    [SerializeField] private GameObject commanderHexPrefab;
    [SerializeField] private GameObject statPrefab;
    [SerializeField] private GameObject tagPrefab;
    [SerializeField] private GameObject skillPrefab;

    [Header("Refrences")]
    [SerializeField] private TextMeshProUGUI commanderName;
    [SerializeField] private TextMeshProUGUI commanderPower;
    [SerializeField] private Transform commanderSkillsContainer;
    [SerializeField] private Transform commanderTagContainer;
    [SerializeField] private TextMeshProUGUI commanderTitle;
    [SerializeField] private TextMeshProUGUI commanderLevel;
    [SerializeField] private TextMeshProUGUI xpText;
    [SerializeField] private Transform commanderIllustration;
    [SerializeField] private Transform commanderHexContainer;
    [SerializeField] private GameObject commanderStatGroup;
    [SerializeField] private StarGroup commanderStarGroup;
    [SerializeField] private Button commanderTalentsButton;
    [SerializeField] private GameObject commanderTalentsNotification;
    [SerializeField] private TextMeshProUGUI commanderTalentsNotificationValue;
    [SerializeField] private CommanderUnlockPanel commanderUnlockPanel;
    [SerializeField] private CommanderStarUpgradePanel commanderStarUpgradePanel;

    [Header("Experience")]
    [SerializeField] private Image commanderXpFill;

    [Header("Stat Icons")]
    [SerializeField] public List<StatIcon> statIcons;

    private AsyncOperationHandle<Sprite> addressableHandle;
    private CommanderDetailPageData _selectedCommander;
    private readonly Dictionary<string, CommanderHex> hexByCommanderId = new();
    private readonly List<CommanderHex> hexesInOrder = new();
    private CommanderHex selectedHex;

    public CommanderDetailPageData SelectedCommander
    {
        get => _selectedCommander;
        set
        {
            _selectedCommander = value;

            if (_selectedCommander != null)
            {
                commanderName.text = _selectedCommander.Name;

                UpdatePageUI();
            }
        }
    }

    private void OnEnable()
    {
        SelectFirstCommander();
    }

    private void Start()
    {
        CommanderManager.Instance.OnCommandersLoaded += OnCommandersLoaded;
        CommanderManager.Instance.OnKingdomCommandersLoaded += OnKingdomCommandersLoaded;
        CommanderManager.Instance.OnCommanderUnlocked += OnCommanderUnlocked;
        CommanderManager.Instance.OnCommanderUpdated += OnCommanderUpdated;
        CommanderManager.Instance.OnCommanderProgress += OnCommanderProgress;

        if (commanderTalentsButton != null) commanderTalentsButton.onClick.AddListener(OnCommanderTalentsButtonClick);

        if (CommanderManager.Instance.Commanders.Count > 0)
            OnCommandersLoaded(CommanderManager.Instance.Commanders);

        if (CommanderManager.Instance.KingdomCommanders.Count > 0)
            OnKingdomCommandersLoaded(CommanderManager.Instance.KingdomCommanders);
    }

    private void OnDestroy()
    {
        if (CommanderManager.Instance == null) return;
        CommanderManager.Instance.OnCommandersLoaded -= OnCommandersLoaded;
        CommanderManager.Instance.OnKingdomCommandersLoaded -= OnKingdomCommandersLoaded;
        CommanderManager.Instance.OnCommanderUnlocked -= OnCommanderUnlocked;
        CommanderManager.Instance.OnCommanderUpdated -= OnCommanderUpdated;
        CommanderManager.Instance.OnCommanderProgress -= OnCommanderProgress;

        if (commanderTalentsButton != null) commanderTalentsButton.onClick.RemoveListener(OnCommanderTalentsButtonClick);
    }

    private bool IsCommanderOwned =>
        SelectedCommander != null && !string.IsNullOrEmpty(SelectedCommander.Id);

    private void OnCommanderTalentsButtonClick()
    {
        if (!IsCommanderOwned) return;

        CommanderTalentsMenu menu = MenuManager.Instance.Get<CommanderTalentsMenu>();
        if (menu != null) menu.Show(SelectedCommander);
    }

    private void OnCommanderProgress(
        KingdomCommander commander, CommanderProgressMessage progress)
    {
        if (SelectedCommander == null || SelectedCommander.Id != commander.Id) return;

        SelectedCommander.Level = commander.Level;
        SelectedCommander.Experience = commander.Experience;

        commanderLevel.text = $"Lv. {SelectedCommander.Level}";
        BuildExperience();

        if (progress.LeveledUp)
            CommanderManager.Instance.FetchKingdomCommanders().Forget();
    }

    private void OnCommandersLoaded(List<Commander> commanders)
    {
        string previousCommanderId = SelectedCommander?.CommanderId;

        ClearChildren(commanderHexContainer);
        hexByCommanderId.Clear();
        hexesInOrder.Clear();
        selectedHex = null;

        foreach (Commander commander in commanders) {
            GameObject commanderHex = Instantiate(commanderHexPrefab, commanderHexContainer);
            CommanderHex commanderHexComponent = commanderHex.GetComponent<CommanderHex>();
            commanderHexComponent.CommanderDetailPage = this;
            commanderHexComponent.SetCommander(commander);
            hexByCommanderId[commander.CommanderId] = commanderHexComponent;
            hexesInOrder.Add(commanderHexComponent);

            AddressableLoader addressableLoader = commanderHex.GetComponent<AddressableLoader>();
            addressableLoader.LoadSprite(commander.HexIconKey, (sprite) => {
                commanderHexComponent.HexSprite = sprite;
                RefreshHex(commanderHexComponent);
            });

            addressableLoader.LoadSprite(commander.HexLockedKey, (sprite) => {
                commanderHexComponent.LockedHexSprite = sprite;
                RefreshHex(commanderHexComponent);
            });

            addressableLoader.LoadSprite(commander.BackgroundIllustrationKey, (sprite) => {
                commanderHexComponent.BackgroundSprite = sprite;
                RefreshHex(commanderHexComponent);
            });

            if (commander.NativeSkills != null) {
                foreach (Skill skill in commander.NativeSkills) {
                    if (skill.Type == "active") {
                        addressableLoader.LoadSprite(skill.IconKey, (sprite) => {
                            commanderHexComponent.NativeActiveSprite = sprite;
                            RefreshHex(commanderHexComponent);
                        }, "nativeActive");
                    }
                    else if (skill.Type == "passive") {
                        addressableLoader.LoadSprite(skill.IconKey, (sprite) => {
                            commanderHexComponent.NativePassiveSprite = sprite;
                            RefreshHex(commanderHexComponent);
                        }, "nativePassive");
                    }
                }
            }

        }

        ApplyKingdomCommanders(CommanderManager.Instance.KingdomCommanders);

        SelectCommanderOrFirst(previousCommanderId);
    }

    private void SelectCommanderOrFirst(string commanderId)
    {
        if (!string.IsNullOrEmpty(commanderId)
            && hexByCommanderId.TryGetValue(commanderId, out CommanderHex hex))
        {
            SelectHex(hex);
            return;
        }

        SelectFirstCommander();
    }

    private void SelectFirstCommander()
    {
        if (hexesInOrder.Count == 0) return;
        SelectHex(hexesInOrder[0]);
    }

    public void SelectHex(CommanderHex hex)
    {
        if (hex == null) return;
        selectedHex = hex;
        SelectedCommander = hex.BuildDetailPageData();
    }

    private void RefreshHex(CommanderHex hex)
    {
        if (hex == null) return;
        hex.UpdateDisplay();
        RefreshIfSelected(hex);
    }

    private void RefreshIfSelected(CommanderHex hex)
    {
        if (hex == null || hex != selectedHex) return;
        SelectedCommander = hex.BuildDetailPageData();
    }

    private static void ClearChildren(Transform container)
    {
        for (int i = container.childCount - 1; i >= 0; i--)
        {
            Transform child = container.GetChild(i);
            child.SetParent(null, false);
            Destroy(child.gameObject);
        }
    }

    private void UpdatePageUI()
    {
        commanderName.text = SelectedCommander.Name;
        commanderPower.text = SelectedCommander.Power.ToString();
        commanderLevel.text = $"Lv. {SelectedCommander.Level}";
        commanderTitle.text = SelectedCommander.Title;
        commanderIllustration.GetComponent<Image>().sprite = SelectedCommander.BackgroundSprite;

        if (commanderTalentsButton != null)
            commanderTalentsButton.gameObject.SetActive(IsCommanderOwned);

        int unspentTalentPoints =
            IsCommanderOwned ? SelectedCommander.UnspentTalentPoints : 0;

        if (commanderTalentsNotificationValue != null)
            commanderTalentsNotificationValue.text = unspentTalentPoints.ToString();

        if (commanderTalentsNotification != null)
            commanderTalentsNotification.SetActive(unspentTalentPoints > 0);

        BuildStats();
        BuildTags();
        BuildStars();
        BuildSkills();
        BuildExperience();
        BuildUnlock();
    }

    private void BuildUnlock()
    {
        if (commanderUnlockPanel != null) commanderUnlockPanel.Show(SelectedCommander);
        if (commanderStarUpgradePanel != null) commanderStarUpgradePanel.Show(SelectedCommander);
    }

    private void BuildExperience()
    {
        CommanderConfigResponse config = CommanderManager.Instance.Config;
        int needed = config?.XpToNextLevel(SelectedCommander.Level) ?? 0;
        bool atMaxLevel = needed <= 0;

        if (commanderXpFill != null)
        {
            commanderXpFill.type = Image.Type.Filled;
            commanderXpFill.fillAmount = atMaxLevel
                ? 1f
                : Mathf.Clamp01((float)SelectedCommander.Experience / needed);
        }

        if (xpText != null)
        {
            xpText.text = atMaxLevel
                ? "MAX"
                : $"{SelectedCommander.Experience} / {needed}";
        }
    }

    private void BuildStats()
    {
        ClearChildren(commanderStatGroup.transform);

        if (SelectedCommander.Stats == null) return;

        foreach (Stat stat in SelectedCommander.Stats)
        {
            if (stat.Value == "0") continue;
            GameObject statObject = Instantiate(statPrefab, commanderStatGroup.transform);
            Sprite statIcon = statIcons.Find(s => s.StatKey == stat.Name)?.Icon;
            statObject.transform.Find("Icon").GetComponent<Image>().sprite = statIcon;
            TextMeshProUGUI statName = statObject.transform.Find("Label").GetComponent<TextMeshProUGUI>();
            TextMeshProUGUI statValue = statObject.transform.Find("Value").GetComponent<TextMeshProUGUI>();
            statName.text = UIUtils.Capitalize(stat.Name);
            statValue.text = stat.Value;

            string statDescription = GameTerms.GetStatDescription(stat.Name);
            if (!string.IsNullOrEmpty(statDescription))
                statObject.GetComponent<TooltipTrigger>()?.SetContent(
                    title: null, body: statDescription, icon: statIcon);
        }
    }

    private void BuildTags()
    {
        ClearChildren(commanderTagContainer);

        if (SelectedCommander.Specializations == null) return;

        for (int i = 0; i < SelectedCommander.Specializations.Length; i++)
        {
            if (i > 2) break;
            string tag = SelectedCommander.Specializations[i];
            GameObject tagObject = Instantiate(tagPrefab, commanderTagContainer.transform);
            tagObject.GetComponent<Pill>().SetText(UIUtils.Capitalize(tag), UIUtils.GetContrastColor(UIUtils.TagColor(tag)));
            tagObject.GetComponent<Pill>().SetColor(UIUtils.TagColor(tag));
        }
    }

    private void BuildStars()
    {
        if (commanderStarGroup == null)
        {
            Debug.LogWarning($"[CommanderDetailPage] No StarGroup assigned on {name}, skipping stars.");
            return;
        }

        CommanderConfigResponse config = CommanderManager.Instance.Config;
        commanderStarGroup.SetStars(SelectedCommander.StarCount, config?.MaxStars ?? 0, config?.PiecesPerStar ?? 0);
    }

    private void BuildSkills()
    {
        ClearChildren(commanderSkillsContainer);

        if (SelectedCommander.NativeSkills == null) return;

        foreach (KingdomCommanderSkill skill in SelectedCommander.NativeSkills)
        {
            GameObject skillObject = Instantiate(skillPrefab, commanderSkillsContainer.transform);
            Sprite skillSprite = null;
            if (skill.Type == "active") {
                skillSprite = SelectedCommander.NativeActiveSprite;
            }
            else if (skill.Type == "passive") {
                skillSprite = SelectedCommander.NativePassiveSprite;
            }
            skillObject.GetComponent<Image>().sprite = skillSprite;

            TooltipTrigger tooltip = skillObject.GetComponent<TooltipTrigger>();
            if (tooltip == null) tooltip = skillObject.AddComponent<TooltipTrigger>();
            string description = SkillFormatter.Format(skill, skill.Level);
            tooltip.SetContent(skill.Name, description, skillSprite);
        }
    }       

    private void OnKingdomCommandersLoaded(List<KingdomCommander> kingdomCommanders)
    {
        ApplyKingdomCommanders(kingdomCommanders);
    }

    private void OnCommanderUnlocked(KingdomCommander kingdomCommander)
    {
        UpgradeHex(kingdomCommander);
    }

    private void OnCommanderUpdated(KingdomCommander kingdomCommander)
    {
        if (!hexByCommanderId.TryGetValue(kingdomCommander.CommanderId, out CommanderHex hex)) return;
        if (hex.Commander is KingdomCommander current && current.StarCount == kingdomCommander.StarCount) return;
        UpgradeHex(kingdomCommander);
    }

    private void ApplyKingdomCommanders(List<KingdomCommander> list)
    {
        if (list == null) return;
        foreach (KingdomCommander kingdomCommander in list) UpgradeHex(kingdomCommander);
    }

    private void UpgradeHex(KingdomCommander kingdomCommander)
    {
        if (!hexByCommanderId.TryGetValue(kingdomCommander.CommanderId, out CommanderHex hex)) return;
        hex.SetCommander(kingdomCommander);
        RefreshIfSelected(hex);
    }

    public void SetSelectedCommander(CommanderDetailPageData commander)
    {
        SelectedCommander = commander;
    }
}

public class CommanderDetailPageData : KingdomCommander
{
    public Sprite BackgroundSprite;
    public Sprite HexSprite;
    public Sprite LockedHexSprite;
    public Sprite NativeActiveSprite;
    public Sprite NativePassiveSprite;
    public List<Stat> Stats;

    public CommanderDetailPageData() { }

    public CommanderDetailPageData(Commander source)
    {
        CommanderId = source.CommanderId;
        Name = source.Name;
        Title = source.Title;
        Type = source.Type;
        HexIconKey = source.HexIconKey;
        HexLockedKey = source.HexLockedKey;
        BackgroundIllustrationKey = source.BackgroundIllustrationKey;
        MarchIconKey = source.MarchIconKey;
        Specializations = source.Specializations;
        Rarity = source.Rarity;
        Strength = source.Strength;
        Dexterity = source.Dexterity;
        Intelligence = source.Intelligence;
        Leadership = source.Leadership;
        StarCount = source.StarCount;
        Siege = source.Siege;
        Power = source.Power;
        MarchSpeedMultiplier = source.MarchSpeedMultiplier;

        if (source is KingdomCommander kc) {
            Id = kc.Id;
            KingdomId = kc.KingdomId;
            Level = kc.Level;
            Rank = kc.Rank;
            Experience = kc.Experience;
            NativeSkills = kc.NativeSkills;
            CustomSkills = kc.CustomSkills;
            TalentPoints = kc.TalentPoints;
            SpentTalentPoints = kc.SpentTalentPoints;
        }
        else if (source.NativeSkills != null)
        {
            var wrapped = new KingdomCommanderSkill[source.NativeSkills.Length];
            for (int i = 0; i < source.NativeSkills.Length; i++)
            {
                var s = source.NativeSkills[i];
                wrapped[i] = new KingdomCommanderSkill
                {
                    SkillId = s.SkillId,
                    Name = s.Name,
                    Type = s.Type,
                    IconKey = s.IconKey,
                    DescriptionTemplate = s.DescriptionTemplate,
                    Effects = s.Effects,
                    TargetType = s.TargetType,
                    SlotType = s.SlotType,
                    SlotNumber = i + 1,
                    Level = 1,
                };
            }
            NativeSkills = wrapped;
        }

        Stats = new List<Stat> {
            new Stat { Name = "strength",     Value = source.Strength.ToString() },
            new Stat { Name = "dexterity",    Value = source.Dexterity.ToString() },
            new Stat { Name = "intelligence", Value = source.Intelligence.ToString() },
            new Stat { Name = "leadership",   Value = source.Leadership.ToString() },
            new Stat { Name = "siege",        Value = source.Siege.ToString() },
        };
    }
}

public class Stat
{
    public string Name;
    public string Value;
}