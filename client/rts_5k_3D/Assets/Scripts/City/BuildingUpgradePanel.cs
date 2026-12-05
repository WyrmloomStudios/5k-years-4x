using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;
using TMPro;
using UnityEngine.UI;

public class BuildingUpgradePanel : MonoBehaviour
{
    [Header("UI")]
    [SerializeField] private TextMeshProUGUI buildingNameText;
    [SerializeField] private GameObject buildingRequirementsContainer;
    [SerializeField] private GameObject buildingIncreasesContainer;

    [Header("Prefabs")]
    [SerializeField] private GameObject requirementsGroupUpgradePanelPrefab;
    [SerializeField] private GameObject resourceRequirementGroupPrefab;
    [SerializeField] private GameObject increaseFromToGroupPrefab;
    [SerializeField] private GameObject levelRequirementGroupPrefab;

    [Header("Sprites")]
    [SerializeField] private Sprite foodSprite;
    [SerializeField] private Sprite woodSprite;
    [SerializeField] private Sprite stoneSprite;
    [SerializeField] private Sprite ironSprite;
    [SerializeField] private Sprite goldSprite;

    [SerializeField] private List<GameObject> permanentObjects = new List<GameObject>();

    [Header("Built at runtime")]
    [SerializeField] private float closeButtonSize = 72f;
    [SerializeField] private float statusFontSize = 26f;
    [SerializeField] private Color closeColor = new Color(0.137f, 0.165f, 0.208f, 1f);
    [SerializeField] private Color textColor = new Color(0.925f, 0.894f, 0.824f, 1f);
    [SerializeField] private Color okColor = new Color(0.45f, 0.82f, 0.45f, 1f);
    [SerializeField] private Color lackColor = new Color(0.92f, 0.4f, 0.36f, 1f);

    public static BuildingUpgradePanel Instance { get; private set; }

    private KingdomBuilding current;
    private Button upgradeButton;
    private TextMeshProUGUI upgradeLabel;
    private TextMeshProUGUI statusText;
    private bool requesting;

    private void Awake()
    {
        Instance = this;
        BindUpgradeButton();
        BuildCloseButton();
        BuildStatusText();
        if (GetComponent<CloseOnClickOutside>() == null) gameObject.AddComponent<CloseOnClickOutside>();
        Hide();
    }

    private void Update()
    {
        Keyboard keyboard = Keyboard.current;
        if (keyboard != null && keyboard.escapeKey.wasPressedThisFrame) Hide();
    }

    public void Show(KingdomBuilding building)
    {
        current = building;
        if (current != null) current.Changed += RefreshUpgradeButton;
        Populate(building);
        statusText.text = string.Empty;
        RefreshUpgradeButton();
        gameObject.SetActive(true);
    }

    public void Hide()
    {
        if (current != null) current.Changed -= RefreshUpgradeButton;
        current = null;
        gameObject.SetActive(false);
    }

    public void Populate(KingdomBuilding building)
    {
        if (buildingNameText != null) buildingNameText.text = $"{building.BuildingName}  Lv. {building.Level}";
        PopulateIncreases(building);
        PopulateRequirements(building);
    }

    private void RefreshUpgradeButton()
    {
        if (upgradeButton == null || current == null) return;
        PlacedBuildingData entry = null;
        BuildingManager.Instance?.TryGetEntry(current, out entry);
        bool upgrading = entry != null && entry.IsUpgrading;
        bool confirmed = entry != null && !string.IsNullOrEmpty(entry.ServerId);

        if (!current.CanUpgrade) SetUpgradeButton("Max level", false);
        else if (upgrading) SetUpgradeButton("Upgrading...", false);
        else if (!confirmed) SetUpgradeButton("Placing...", false);
        else if (requesting) SetUpgradeButton("Requesting...", false);
        else SetUpgradeButton($"Upgrade to Lv. {current.Level + 1}", true);
    }

    private void SetUpgradeButton(string label, bool interactable)
    {
        upgradeButton.interactable = interactable;
        if (upgradeLabel != null) upgradeLabel.text = label;
    }

    private async void OnUpgradeClicked()
    {
        if (current == null || requesting || BuildingManager.Instance == null) return;
        if (!BuildingManager.Instance.TryGetEntry(current, out PlacedBuildingData entry)) return;
        requesting = true;
        RefreshUpgradeButton();
        string error = await BuildingManager.Instance.RequestUpgrade(entry);
        requesting = false;
        if (this == null || !gameObject.activeSelf) return;
        if (error == null)
        {
            Hide();
            return;
        }
        statusText.color = lackColor;
        statusText.text = FriendlyError(error);
        RefreshUpgradeButton();
    }

    private static string FriendlyError(string code)
    {
        if (code.StartsWith("NOT_ENOUGH_"))
            return $"Not enough {code.Substring("NOT_ENOUGH_".Length).ToLowerInvariant()}.";
        return code switch
        {
            "REQUIREMENTS_NOT_MET" => "Requirements not met.",
            "ALREADY_UPGRADING" => "This building is already upgrading.",
            "MAX_LEVEL" => "This building is at max level.",
            _ => "Upgrade failed.",
        };
    }

    private void BindUpgradeButton()
    {
        foreach (Button button in GetComponentsInChildren<Button>(true))
        {
            if (button.name != "UpgradeButton") continue;
            upgradeButton = button;
            upgradeLabel = button.GetComponentInChildren<TextMeshProUGUI>(true);
            button.onClick.AddListener(OnUpgradeClicked);
            return;
        }
        Debug.LogWarning("[BuildingUpgradePanel] UpgradeButton not found in the panel prefab.");
    }

    private void BuildCloseButton()
    {
        GameObject closeObject = new GameObject("Close", typeof(RectTransform));
        closeObject.layer = gameObject.layer;
        closeObject.transform.SetParent(transform, false);
        RectTransform rect = (RectTransform)closeObject.transform;
        rect.anchorMin = rect.anchorMax = new Vector2(1f, 1f);
        rect.pivot = new Vector2(1f, 1f);
        rect.anchoredPosition = new Vector2(-24f, -24f);
        rect.sizeDelta = new Vector2(closeButtonSize, closeButtonSize);
        Image background = closeObject.AddComponent<Image>();
        background.color = closeColor;
        Button button = closeObject.AddComponent<Button>();
        button.targetGraphic = background;
        button.onClick.AddListener(Hide);
        TextMeshProUGUI label = CreateText("Label", rect, "X", closeButtonSize * 0.5f);
        label.alignment = TextAlignmentOptions.Center;
        label.rectTransform.anchorMin = Vector2.zero;
        label.rectTransform.anchorMax = Vector2.one;
        label.rectTransform.offsetMin = Vector2.zero;
        label.rectTransform.offsetMax = Vector2.zero;
        permanentObjects.Add(closeObject);
    }

    private void BuildStatusText()
    {
        statusText = CreateText("Status", (RectTransform)transform, string.Empty, statusFontSize);
        statusText.alignment = TextAlignmentOptions.Center;
        RectTransform rect = statusText.rectTransform;
        rect.anchorMin = rect.anchorMax = new Vector2(0.5f, 0f);
        rect.pivot = new Vector2(0.5f, 0f);
        rect.anchoredPosition = new Vector2(0f, 160f);
        rect.sizeDelta = new Vector2(900f, 40f);
        statusText.color = okColor;
        permanentObjects.Add(statusText.gameObject);
    }

    private TextMeshProUGUI CreateText(string objectName, RectTransform parent, string value, float size)
    {
        GameObject textObject = new GameObject(objectName, typeof(RectTransform));
        textObject.layer = gameObject.layer;
        textObject.transform.SetParent(parent, false);
        TextMeshProUGUI text = textObject.AddComponent<TextMeshProUGUI>();
        text.font = TMP_Settings.defaultFontAsset;
        text.text = value;
        text.fontSize = size;
        text.fontStyle = FontStyles.Bold;
        text.color = textColor;
        text.raycastTarget = false;
        return text;
    }

    private void PopulateIncreases(KingdomBuilding building)
    {
        ClearChildren(buildingIncreasesContainer);

        foreach (var change in building.GetUpgradeImprovements())
        {
            var row = Instantiate(increaseFromToGroupPrefab, buildingIncreasesContainer.transform);
            row.GetComponent<IncreaseFromToGroup>()
                ?.Set(Capitalize(change.ResourceId), change.From, change.To);
        }
    }

    private void PopulateRequirements(KingdomBuilding building)
    {
        ClearChildren(buildingRequirementsContainer);

        var cost = building.UpgradeCost;
        if (cost != null)
        {
            List<UpgradeableRequirement> amounts = new List<UpgradeableRequirement>();
            if (cost.Food > 0) amounts.Add(new UpgradeableRequirement { required = cost.Food, icon = foodSprite, type = typeOfRequirement.Resource, title = "Food" });
            if (cost.Wood > 0) amounts.Add(new UpgradeableRequirement { required = cost.Wood, icon = woodSprite, type = typeOfRequirement.Resource, title = "Wood" });
            if (cost.Stone > 0) amounts.Add(new UpgradeableRequirement { required = cost.Stone, icon = stoneSprite, type = typeOfRequirement.Resource, title = "Stone" });
            if (cost.Iron > 0) amounts.Add(new UpgradeableRequirement { required = cost.Iron, icon = ironSprite, type = typeOfRequirement.Resource, title = "Iron" });
            if (cost.Gold > 0) amounts.Add(new UpgradeableRequirement { required = cost.Gold, icon = goldSprite, type = typeOfRequirement.Resource, title = "Gold" });

            GameObject group = Instantiate(requirementsGroupUpgradePanelPrefab, buildingRequirementsContainer.transform);
            group.GetComponent<RequirementsGroupUpgradePanel>()?.BuildResourceRequirements(amounts);
        }

        var buildingReqs = building.UpgradeRequirements?.Buildings;
        if (buildingReqs != null)
        {
            foreach (var req in buildingReqs)
            {
                int currentLevel = BuildingManager.Instance != null
                    ? BuildingManager.Instance.GetHighestLevel(req.Key)
                    : 0;

                GameObject row = Instantiate(levelRequirementGroupPrefab, buildingRequirementsContainer.transform);
                row.GetComponent<LevelRequirementGroup>()?.Set(req.Value, currentLevel);
            }
        }
    }

    private void ClearChildren(GameObject container)
    {
        for (int i = container.transform.childCount - 1; i >= 0; i--)
        {
            var child = container.transform.GetChild(i).gameObject;
            if (!permanentObjects.Contains(child))
                Destroy(child);
        }
    }

    private static string Capitalize(string s)
        => string.IsNullOrEmpty(s) ? s : char.ToUpper(s[0]) + s.Substring(1);
}
