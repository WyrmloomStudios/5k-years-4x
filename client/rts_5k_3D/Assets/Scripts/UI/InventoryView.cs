using System.Collections.Generic;
using Cysharp.Threading.Tasks;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class InventoryView : MonoBehaviour
{
    public const string AllCategory = "all";
    public static readonly string[] Categories = { AllCategory, "resources", "speedups", "equipment", "materials", "medals", "other", "ammunition" };
    private const string PlaceTabsAfter = "materials";
    private const int MaxUsePerRequest = 99_999;

    [Header("Tabs")]
    [SerializeField] private Button[] tabButtons;
    [SerializeField] private Image[] tabBackgrounds;
    [SerializeField] private Color tabColor = new Color(0.137f, 0.165f, 0.208f, 1f);
    [SerializeField] private Color selectedTabColor = new Color(0.776f, 0.565f, 0.247f, 1f);

    [Header("Grid")]
    [SerializeField] private Transform gridContent;
    [SerializeField] private InventoryTile tileTemplate;
    [SerializeField] private ScrollRect gridScroll;
    [SerializeField] private TextMeshProUGUI emptyText;

    [Header("Detail")]
    [SerializeField] private GameObject detailRoot;
    [SerializeField] private TextMeshProUGUI detailTitle;
    [SerializeField] private Image detailIconBackground;
    [SerializeField] private Image detailIcon;
    [SerializeField] private TextMeshProUGUI detailDescription;
    [SerializeField] private GameObject quantityRow;
    [SerializeField] private Button minusButton;
    [SerializeField] private Button plusButton;
    [SerializeField] private Slider quantitySlider;
    [SerializeField] private TMP_InputField quantityInput;
    [SerializeField] private TextMeshProUGUI quantityMaxText;
    [SerializeField] private Button useButton;
    [SerializeField] private TextMeshProUGUI useButtonLabel;
    [SerializeField] private InventoryTargetPicker targetPicker;

    private readonly List<InventoryTile> tiles = new List<InventoryTile>();
    private string category = AllCategory;
    private string selectedItemId;
    private int useQuantity = 1;
    private bool updatingSlider;
    private bool isUsing;
    private string loadedDetailIconKey;

    private void Awake()
    {
        tileTemplate.gameObject.SetActive(false);
        AddMissingTabs();
        for (int index = 0; index < tabButtons.Length && index < Categories.Length; index++)
        {
            string tabCategory = Categories[index];
            tabButtons[index].onClick.AddListener(() => SelectCategory(tabCategory));
        }
        minusButton.onClick.AddListener(() => SetUseQuantity(useQuantity - 1));
        plusButton.onClick.AddListener(() => SetUseQuantity(useQuantity + 1));
        quantitySlider.wholeNumbers = true;
        quantitySlider.onValueChanged.AddListener(value =>
        {
            if (!updatingSlider) SetUseQuantity((int)value);
        });
        quantityInput.contentType = TMP_InputField.ContentType.IntegerNumber;
        quantityInput.characterLimit = MaxUsePerRequest.ToString().Length;
        quantityInput.onEndEdit.AddListener(OnQuantityEntered);
        useButton.onClick.AddListener(OnUseClicked);
    }

    private void AddMissingTabs()
    {
        if (tabButtons == null || tabButtons.Length == 0 || tabButtons.Length >= Categories.Length) return;
        List<Button> buttons = new List<Button>(tabButtons);
        List<Image> backgrounds = new List<Image>(tabBackgrounds ?? new Image[0]);
        Button template = tabButtons[tabButtons.Length - 1];
        int anchorIndex = System.Array.IndexOf(Categories, PlaceTabsAfter);
        Transform anchorTab = anchorIndex >= 0 && anchorIndex < tabButtons.Length ? tabButtons[anchorIndex].transform : template.transform;
        int siblingIndex = anchorTab.GetSiblingIndex();

        for (int index = tabButtons.Length; index < Categories.Length; index++)
        {
            string label = TabLabel(Categories[index]);
            Button tab = Instantiate(template, template.transform.parent);
            tab.name = $"Tab{label}";
            for (int listener = 0; listener < tab.onClick.GetPersistentEventCount(); listener++)
                tab.onClick.SetPersistentListenerState(listener, UnityEngine.Events.UnityEventCallState.Off);
            TextMeshProUGUI text = tab.GetComponentInChildren<TextMeshProUGUI>(true);
            if (text != null) text.text = label;
            tab.transform.SetSiblingIndex(++siblingIndex);
            buttons.Add(tab);
            Image background = tab.targetGraphic as Image;
            backgrounds.Add(background != null ? background : tab.GetComponent<Image>());
        }

        tabButtons = buttons.ToArray();
        tabBackgrounds = backgrounds.ToArray();
    }

    private static string TabLabel(string tabCategory)
    {
        if (string.IsNullOrEmpty(tabCategory)) return string.Empty;
        return char.ToUpperInvariant(tabCategory[0]) + tabCategory.Substring(1);
    }

    private void OnQuantityEntered(string entered)
    {
        if (int.TryParse(entered, out int quantity)) SetUseQuantity(quantity);
        else SetUseQuantity(useQuantity);
    }

    private void OnEnable()
    {
        Inventory.OnInventoryChanged += Render;
        Render();
        if (gridScroll != null) gridScroll.verticalNormalizedPosition = 1f;
    }

    private void OnDisable()
    {
        Inventory.OnInventoryChanged -= Render;
        if (targetPicker != null) targetPicker.Hide();
    }

    private void SelectCategory(string newCategory)
    {
        if (category == newCategory) return;
        category = newCategory;
        if (targetPicker != null) targetPicker.Hide();
        Render();
        if (gridScroll != null) gridScroll.verticalNormalizedPosition = 1f;
    }

    private List<InventoryItem> VisibleItems()
    {
        List<InventoryItem> visible = new List<InventoryItem>();
        if (Inventory.Instance == null) return visible;
        foreach (InventoryItem item in Inventory.Instance.Items)
            if (item.GetQuantity() > 0 && (category == AllCategory || item.GetCategory() == category))
                visible.Add(item);
        return visible;
    }

    private void Render()
    {
        for (int index = 0; index < tabBackgrounds.Length && index < Categories.Length; index++)
            tabBackgrounds[index].color = Categories[index] == category ? selectedTabColor : tabColor;

        List<InventoryItem> visible = VisibleItems();
        while (tiles.Count < visible.Count)
        {
            InventoryTile tile = Instantiate(tileTemplate, gridContent);
            tiles.Add(tile);
        }
        for (int index = 0; index < tiles.Count; index++)
        {
            bool shown = index < visible.Count;
            tiles[index].gameObject.SetActive(shown);
            if (shown) tiles[index].Bind(visible[index], Select);
        }

        emptyText.gameObject.SetActive(visible.Count == 0);
        InventoryItem selected = visible.Find(item => item.GetItemId() == selectedItemId) ?? (visible.Count > 0 ? visible[0] : null);
        ShowDetail(selected);
    }

    private void Select(InventoryItem item)
    {
        if (item == null || item.GetItemId() == selectedItemId) return;
        if (targetPicker != null) targetPicker.Hide();
        ShowDetail(item);
    }

    private void ShowDetail(InventoryItem item)
    {
        string previous = selectedItemId;
        selectedItemId = item?.GetItemId();
        foreach (InventoryTile tile in tiles)
            if (tile.gameObject.activeSelf) tile.SetSelected(tile.Item != null && tile.Item.GetItemId() == selectedItemId);

        if (previous != selectedItemId && targetPicker != null) targetPicker.Hide();
        detailRoot.SetActive(item != null);
        if (item == null) return;

        detailTitle.text = item.GetDisplayName();
        UIUtils.ApplyRarityBackground(detailIconBackground, item.GetRarity());
        detailDescription.text = string.IsNullOrEmpty(item.GetDescription()) ? DefaultDescription(item) : item.GetDescription();
        LoadDetailIcon(item.GetIconKey());

        int max = MaxUsable(item);
        if (previous != selectedItemId) useQuantity = 1;
        quantityRow.SetActive(item.IsUsable() && max > 1);
        updatingSlider = true;
        quantitySlider.minValue = 1;
        quantitySlider.maxValue = Mathf.Max(1, max);
        updatingSlider = false;
        SetUseQuantity(useQuantity);

        useButton.gameObject.SetActive(item.IsUsable());
        useButton.interactable = !isUsing;
        useButtonLabel.text = item.NeedsTarget() ? "Use..." : "Use";
    }

    private static int MaxUsable(InventoryItem item)
    {
        if (!item.IsUsable()) return 0;
        return item.IsBulkUsable() ? Mathf.Min(item.GetQuantity(), MaxUsePerRequest) : 1;
    }

    private void SetUseQuantity(int quantity)
    {
        InventoryItem item = SelectedItem();
        int max = item != null ? Mathf.Max(1, MaxUsable(item)) : 1;
        useQuantity = Mathf.Clamp(quantity, 1, max);
        quantitySlider.SetValueWithoutNotify(useQuantity);
        quantityInput.SetTextWithoutNotify(useQuantity.ToString());
        quantityMaxText.text = $"/{max}";
        minusButton.interactable = useQuantity > 1;
        plusButton.interactable = useQuantity < max;
    }

    private InventoryItem SelectedItem() =>
        Inventory.Instance != null && selectedItemId != null ? Inventory.Instance.Find(selectedItemId) : null;

    private void OnUseClicked()
    {
        InventoryItem item = SelectedItem();
        if (item == null || isUsing || !item.IsUsable()) return;
        if (item.NeedsTarget())
        {
            int quantity = useQuantity;
            targetPicker.Show(item.GetTarget(), targetId => UseSelected(item, quantity, targetId).Forget());
            return;
        }
        UseSelected(item, useQuantity, null).Forget();
    }

    private async UniTaskVoid UseSelected(InventoryItem item, int quantity, string targetId)
    {
        InventoryItem held = SelectedItem();
        if (isUsing || held == null || held.GetItemId() != item.GetItemId()) return;
        quantity = Mathf.Min(quantity, MaxUsable(held));
        if (quantity <= 0) return;
        isUsing = true;
        useButton.interactable = false;
        string queueId = item.GetTarget() == InventoryItem.TargetTrainingQueue ? targetId : null;
        string commanderId = item.GetTarget() == InventoryItem.TargetCommander ? targetId : null;
        UseItemResultDto result = await Inventory.Instance.UseItem(item, quantity, queueId, commanderId);
        if (this == null) return;
        isUsing = false;
        useButton.interactable = true;
        if (result != null && commanderId != null && CommanderManager.Instance != null)
            CommanderManager.Instance.FetchKingdomCommanders().Forget();
        if (result != null && result.Kind == "random_resource_crate") ShowChestResult(result);
    }

    private void ShowChestResult(UseItemResultDto result)
    {
        if (Tooltip.Instance == null || result.Result == null || !result.Result.TryGetValue("granted", out object granted) || granted == null) return;
        System.Text.StringBuilder body = new System.Text.StringBuilder();
        foreach (Newtonsoft.Json.Linq.JToken grant in Newtonsoft.Json.Linq.JToken.FromObject(granted))
        {
            string resource = grant.Value<string>("resource") ?? "";
            long amount = grant.Value<long>("amount");
            string label = resource.Length > 0 ? char.ToUpperInvariant(resource[0]) + resource.Substring(1) : resource;
            body.AppendLine($"+{amount:N0} {label}");
        }
        if (body.Length == 0) return;
        Tooltip.Instance.Show(new TooltipData("Chest opened", body.ToString().TrimEnd()), UIUtils.GetPointerPosition(), this, true);
    }

    private void LoadDetailIcon(string iconKey)
    {
        if (iconKey == loadedDetailIconKey && detailIcon.sprite != null) return;
        loadedDetailIconKey = iconKey;
        AddressableLoader loader = AddressableLoader.For(detailIcon.gameObject);
        loader.Release("detail");
        detailIcon.sprite = null;
        detailIcon.enabled = false;
        if (string.IsNullOrEmpty(iconKey)) return;
        loader.LoadSprite(iconKey, sprite =>
        {
            if (this == null || loadedDetailIconKey != iconKey) return;
            detailIcon.sprite = sprite;
            detailIcon.enabled = sprite != null;
        }, "detail");
    }

    private static string DefaultDescription(InventoryItem item)
    {
        switch (item.GetKind())
        {
            case "random_resource_crate": return $"Use to receive {InventoryItem.Abbreviate(item.GetAmount())} of a random resource.";
            case "resource_crate": return $"Use to receive {InventoryItem.Abbreviate(item.GetAmount())} {item.GetResource()}.";
            case "speedup_training": return $"Use to shorten a troop training by {InventoryItem.FormatDuration(item.GetDurationSeconds())}.";
            case "commander_xp": return $"Use to give a commander {InventoryItem.Abbreviate(item.GetAmount())} experience.";
            default: return item.IsUsable() ? "" : "This item can't be used from the inventory.";
        }
    }
}
