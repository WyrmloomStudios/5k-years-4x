using System.Collections.Generic;
using System.Linq;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class KingdomConstructPanel : MonoBehaviour
{
    public const string AllCategory = "all";

    [Header("Prefab parts")]
    [SerializeField] private Button closeButton;
    [SerializeField] private RectTransform tabsRow;
    [SerializeField] private RectTransform cardsContent;
    [SerializeField] private BuildingCard cardPrefab;
    [SerializeField] private TextMeshProUGUI statusText;

    [Header("Colors")]
    [SerializeField] private Color cardColor = new Color(0.137f, 0.165f, 0.208f, 1f);
    [SerializeField] private Color lockedCardColor = new Color(0.12f, 0.13f, 0.15f, 1f);
    [SerializeField] private Color accentColor = new Color(0.776f, 0.565f, 0.247f, 1f);
    [SerializeField] private Color textColor = new Color(0.925f, 0.894f, 0.824f, 1f);
    [SerializeField] private Color mutedColor = new Color(0.7f, 0.68f, 0.62f, 1f);
    [SerializeField] private Color okColor = new Color(0.45f, 0.82f, 0.45f, 1f);
    [SerializeField] private Color lackColor = new Color(0.92f, 0.4f, 0.36f, 1f);

    private readonly List<BuildingCard> cards = new List<BuildingCard>();
    private readonly List<ConstructTab> tabs = new List<ConstructTab>();
    private CanvasGroup group;
    private string category = AllCategory;
    private bool subscribed;

    private void Awake()
    {
        EditModeVisibility legacy = GetComponent<EditModeVisibility>();
        if (legacy != null) legacy.enabled = false;
        group = GetComponent<CanvasGroup>();
        if (group == null) group = gameObject.AddComponent<CanvasGroup>();

        if (closeButton != null) closeButton.onClick.AddListener(() => EditModeManager.Instance?.ExitEditMode());
        tabs.Clear();
        if (tabsRow != null) tabs.AddRange(tabsRow.GetComponentsInChildren<ConstructTab>(true));
        foreach (ConstructTab tab in tabs) tab.Bind(SelectCategory);
        foreach (BuildingCard existing in cardsContent.GetComponentsInChildren<BuildingCard>(true))
            Destroy(existing.gameObject);
        ApplyVisibility();
    }

    private void OnEnable()
    {
        EditModeManager.EditModeChanged += OnEditModeChanged;
        BuildingPlacer.PlacingChanged += OnPlacingChanged;
        BuildingManager.PlacementFailed += OnPlacementFailed;
        TrySubscribeResources();
        ApplyVisibility();
    }

    private void OnDisable()
    {
        EditModeManager.EditModeChanged -= OnEditModeChanged;
        BuildingPlacer.PlacingChanged -= OnPlacingChanged;
        BuildingManager.PlacementFailed -= OnPlacementFailed;
        if (subscribed && ResourceManager.Instance != null) ResourceManager.Instance.OnResourcesChanged -= Refresh;
        subscribed = false;
    }

    private void Update()
    {
        if (!subscribed) TrySubscribeResources();
    }

    private void TrySubscribeResources()
    {
        if (subscribed || ResourceManager.Instance == null) return;
        ResourceManager.Instance.OnResourcesChanged += Refresh;
        subscribed = true;
    }

    private void OnEditModeChanged(bool editing)
    {
        if (editing) statusText.text = string.Empty;
        ApplyVisibility();
    }

    private void OnPlacingChanged(bool placing) => ApplyVisibility();

    private void OnPlacementFailed(string reason)
    {
        EditModeManager.Instance?.EnterEditMode();
        ApplyVisibility();
        statusText.color = lackColor;
        statusText.text = FailureText(reason);
    }

    private static string FailureText(string reason)
    {
        return reason switch
        {
            "NOT_ENOUGH_RESOURCES" or "INSUFFICIENT_RESOURCES" => "Not enough resources.",
            "NOT_ENOUGH_FOOD" => "Not enough food.",
            "NOT_ENOUGH_WOOD" => "Not enough wood.",
            "NOT_ENOUGH_STONE" => "Not enough stone.",
            "NOT_ENOUGH_GOLD" => "Not enough gold.",
            "REQUIREMENTS_NOT_MET" => "Requirements not met.",
            "BUILDING_LIMIT_REACHED" or "MAX_COUNT_REACHED" => "You already have the most of these you can build.",
            "OUT_OF_BOUNDS" => "That spot is outside the build area.",
            "OVERLAPS_EXISTING" => "That spot overlaps another building.",
            "INVALID_BUILDING_TYPE" => "This building can't be placed yet.",
            "INVALID_PLACEMENT" => "Can't build there.",
            _ => $"Couldn't build: {reason}",
        };
    }

    private bool ShouldShow => EditModeManager.IsEditing && !BuildingPlacer.IsPlacingNow;

    private void ApplyVisibility()
    {
        if (group == null) return;
        bool visible = ShouldShow;
        group.alpha = visible ? 1f : 0f;
        group.interactable = visible;
        group.blocksRaycasts = visible;
        if (visible) Refresh();
    }

    private void SelectCategory(string selected)
    {
        category = selected;
        Refresh();
    }

    private void Refresh()
    {
        if (!ShouldShow || cardPrefab == null || cardsContent == null) return;
        if (BuildingManager.Instance == null || !BuildingManager.Instance.IsLoaded || !BuildingConfigService.Instance.IsLoaded) return;

        foreach (ConstructTab tab in tabs) tab.SetSelected(tab.Category == category, accentColor, cardColor);

        List<BuildingTypeConfigDto> visible = BuildingConfigService.Instance.All
            .Where(config => category == AllCategory || (config.Categories != null && config.Categories.Contains(category)))
            .ToList();

        while (cards.Count < visible.Count) cards.Add(Instantiate(cardPrefab, cardsContent));
        for (int index = 0; index < cards.Count; index++)
        {
            BuildingCard card = cards[index];
            bool active = index < visible.Count;
            if (card.gameObject.activeSelf != active) card.gameObject.SetActive(active);
            if (!active) continue;
            FillCard(card, visible[index]);
        }
    }

    private void FillCard(BuildingCard card, BuildingTypeConfigDto config)
    {
        BuildingManager manager = BuildingManager.Instance;
        string id = config.Type;
        bool hasDefinition = manager.HasDefinition(id);
        string blocker = hasDefinition ? manager.ConstructBlocker(id) : "Not in client catalog";
        int owned = manager.OwnedCount(id);
        string ownedText = config.MaxCount.HasValue ? $"{owned} / {config.MaxCount.Value}" : $"{owned} built";
        string cost = CostText(config.ConstructCost, out bool affordable);
        Sprite sprite = hasDefinition && AuthManager.Instance != null
            ? manager.GetDefinition(id)?.GetUiImage(AuthManager.Instance.Faction)
            : null;
        bool locked = blocker != null;

        card.Show(config.DisplayName, ownedText, cost, sprite, locked ? lockedCardColor : cardColor, locked, () => Pick(id));
        if (locked) card.SetStatus(blocker, lackColor);
        else if (!affordable) card.SetStatus("Not enough resources", lackColor);
        else card.SetStatus("Tap to place", okColor);
    }

    private string CostText(UpgradeCostDto cost, out bool affordable)
    {
        affordable = true;
        if (cost == null) return string.Empty;
        ResourceManager resources = ResourceManager.Instance;
        List<string> parts = new List<string>();
        bool enoughForAll = true;
        void Add(string label, int amount, long have)
        {
            if (amount <= 0) return;
            bool enough = resources == null || have >= amount;
            if (!enough) enoughForAll = false;
            string color = ColorUtility.ToHtmlStringRGB(enough ? textColor : lackColor);
            parts.Add($"<color=#{color}>{label} {UIUtils.FormatNumberCompact(amount)}</color>");
        }
        Add("Food", cost.Food, resources?.Food ?? 0);
        Add("Wood", cost.Wood, resources?.Wood ?? 0);
        Add("Stone", cost.Stone, resources?.Stone ?? 0);
        Add("Iron", cost.Iron, resources?.Iron ?? 0);
        Add("Gold", cost.Gold, resources?.Gold ?? 0);
        affordable = enoughForAll;
        string time = cost.DurationSeconds > 0 ? $"\n<color=#{ColorUtility.ToHtmlStringRGB(mutedColor)}>{FormatDuration(cost.DurationSeconds)}</color>" : string.Empty;
        return string.Join("  ", parts) + time;
    }

    private static string FormatDuration(int totalSeconds)
    {
        int hours = totalSeconds / 3600;
        int minutes = totalSeconds % 3600 / 60;
        int seconds = totalSeconds % 60;
        if (hours > 0) return $"{hours}h {minutes:00}m";
        if (minutes > 0) return $"{minutes}m {seconds:00}s";
        return $"{seconds}s";
    }

    private void Pick(string buildingId)
    {
        statusText.text = string.Empty;
        BuildingPlacer.Instance?.BeginPlacement(buildingId);
    }
}
