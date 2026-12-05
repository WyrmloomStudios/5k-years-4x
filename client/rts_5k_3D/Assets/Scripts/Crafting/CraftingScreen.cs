using System;
using System.Collections.Generic;
using System.Linq;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class CraftingScreen : MonoBehaviour
{
    private static readonly string[] Categories = { "refining", "gear", "ammunition" };
    private static readonly string[] CategoryLabels = { "Refining", "Gear", "Ammunition" };

    [Header("Layout")]
    [SerializeField] private Vector2 panelSize = new Vector2(1240f, 780f);
    [SerializeField] private float listWidth = 500f;
    [SerializeField] private float rowHeight = 92f;
    [SerializeField] private float rowIconSize = 72f;
    [SerializeField] private float detailIconSize = 168f;
    [SerializeField] private float inputIconSize = 60f;

    [Header("Colors")]
    [SerializeField] private Color backdropColor = new Color(0f, 0f, 0f, 0.6f);
    [SerializeField] private Color panelColor = new Color(0.106f, 0.125f, 0.161f, 0.98f);
    [SerializeField] private Color sectionColor = new Color(0.137f, 0.165f, 0.208f, 1f);
    [SerializeField] private Color accentColor = new Color(0.776f, 0.565f, 0.247f, 1f);
    [SerializeField] private Color textColor = new Color(0.925f, 0.894f, 0.824f, 1f);
    [SerializeField] private Color mutedColor = new Color(0.7f, 0.68f, 0.62f, 1f);
    [SerializeField] private Color haveColor = new Color(0.45f, 0.82f, 0.45f, 1f);
    [SerializeField] private Color lackColor = new Color(0.92f, 0.4f, 0.36f, 1f);

    private class RecipeRow
    {
        public GameObject root;
        public Image background;
        public Image rarity;
        public Image icon;
        public TextMeshProUGUI name;
        public TextMeshProUGUI craftable;
        public string iconKey;
    }

    private class InputRow
    {
        public GameObject root;
        public Image rarity;
        public Image icon;
        public TextMeshProUGUI name;
        public TextMeshProUGUI count;
        public string iconKey;
    }

    private readonly List<RecipeRow> recipeRows = new List<RecipeRow>();
    private readonly List<InputRow> inputRows = new List<InputRow>();
    private readonly List<Image> tabBackgrounds = new List<Image>();
    private RecipeDto[] recipes = new RecipeDto[0];
    private string category = Categories[0];
    private string selectedRecipeKey;
    private int times = 1;
    private bool loading;
    private bool reloadQueued;
    private bool crafting;
    private bool cancelling;
    private CraftingJobDto activeJob;
    private float nextTickAt;
    private TMP_FontAsset font;

    private RectTransform jobBar;
    private RectTransform jobFill;
    private TextMeshProUGUI jobText;
    private Button cancelButton;
    private TextMeshProUGUI cancelLabel;

    private RectTransform listContent;
    private GameObject detailRoot;
    private Image detailRarity;
    private Image detailIcon;
    private TextMeshProUGUI detailName;
    private TextMeshProUGUI detailMakes;
    private RectTransform inputsContent;
    private TextMeshProUGUI timesText;
    private Button craftButton;
    private TextMeshProUGUI craftButtonLabel;
    private TextMeshProUGUI statusText;
    private TextMeshProUGUI emptyText;
    private string detailIconKey;

    private void Awake()
    {
        Build();
    }

    private void OnEnable()
    {
        Inventory.OnInventoryChanged += HandleInventoryChanged;
        CraftingClient.Completed += HandleCraftingCompleted;
        statusText.text = string.Empty;
        LoadRecipes();
    }

    private void OnDisable()
    {
        Inventory.OnInventoryChanged -= HandleInventoryChanged;
        CraftingClient.Completed -= HandleCraftingCompleted;
    }

    private void Update()
    {
        if (activeJob == null || Time.unscaledTime < nextTickAt) return;
        nextTickAt = Time.unscaledTime + 0.2f;
        ShowJob();
    }

    private void HandleCraftingCompleted(CraftingCompletedMessage message)
    {
        if (!isActiveAndEnabled || message == null) return;
        statusText.color = haveColor;
        statusText.text = $"Made {message.quantity} {message.name}.";
        activeJob = null;
        ShowJob();
        LoadRecipes();
    }

    public void Close()
    {
        gameObject.SetActive(false);
    }

    private void HandleInventoryChanged()
    {
        if (isActiveAndEnabled) LoadRecipes();
    }

    private async void LoadRecipes()
    {
        if (loading)
        {
            reloadQueued = true;
            return;
        }
        loading = true;
        try
        {
            do
            {
                reloadQueued = false;
                RecipeListResponse fetched = await CraftingClient.FetchRecipes();
                if (this == null) return;
                recipes = fetched.Recipes ?? new RecipeDto[0];
                activeJob = fetched.Job;
            } while (reloadQueued);
            ShowRecipes();
        }
        catch (Exception exception)
        {
            Debug.LogError($"[Crafting] Failed to load recipes: {exception.Message}");
            if (this != null) statusText.text = "Could not load recipes.";
        }
        finally
        {
            loading = false;
        }
    }

    private void SelectCategory(string selectedCategory)
    {
        category = selectedCategory;
        selectedRecipeKey = null;
        times = 1;
        ShowRecipes();
    }

    private void SelectRecipe(string recipeKey)
    {
        if (selectedRecipeKey != recipeKey) times = 1;
        selectedRecipeKey = recipeKey;
        statusText.text = string.Empty;
        ShowRecipes();
    }

    private List<RecipeDto> VisibleRecipes()
    {
        return recipes.Where(recipe => recipe.Category == category).ToList();
    }

    private RecipeDto SelectedRecipe()
    {
        return recipes.FirstOrDefault(recipe => recipe.Key == selectedRecipeKey);
    }

    private void ShowRecipes()
    {
        for (int index = 0; index < tabBackgrounds.Count; index++)
            tabBackgrounds[index].color = Categories[index] == category ? accentColor : sectionColor;

        List<RecipeDto> visible = VisibleRecipes();
        if (SelectedRecipe() == null || SelectedRecipe().Category != category)
            selectedRecipeKey = visible.Count > 0 ? visible[0].Key : null;

        while (recipeRows.Count < visible.Count) recipeRows.Add(BuildRecipeRow());
        for (int index = 0; index < recipeRows.Count; index++)
        {
            RecipeRow row = recipeRows[index];
            bool active = index < visible.Count;
            row.root.SetActive(active);
            if (!active) continue;
            RecipeDto recipe = visible[index];
            row.root.GetComponent<Button>().onClick.RemoveAllListeners();
            row.root.GetComponent<Button>().onClick.AddListener(() => SelectRecipe(recipe.Key));
            row.background.color = recipe.Key == selectedRecipeKey ? accentColor * new Color(1f, 1f, 1f, 0.45f) : sectionColor;
            row.name.text = recipe.Output.Quantity > 1 ? $"{recipe.Output.Name} x{recipe.Output.Quantity}" : recipe.Output.Name;
            RecipeRequirementDto locked = recipe.FirstUnmet();
            row.craftable.text = locked != null
                ? $"Needs {locked.Label} {locked.Level}"
                : recipe.Craftable > 0 ? $"Can make {recipe.Craftable}" : "Missing materials";
            row.craftable.color = locked != null ? lackColor : recipe.Craftable > 0 ? haveColor : mutedColor;
            UIUtils.ApplyRarityBackground(row.rarity, recipe.Output.Rarity);
            row.iconKey = LoadIcon(row.root, row.icon, recipe.Output.IconKey, row.iconKey);
        }

        emptyText.gameObject.SetActive(visible.Count == 0);
        ShowJob();
        ShowDetail();
    }

    private void ShowJob()
    {
        if (jobBar == null) return;
        bool running = activeJob != null;
        if (jobBar.gameObject.activeSelf != running) jobBar.gameObject.SetActive(running);
        if (!running) return;
        long now = ServerClock.UtcNowEpochMs;
        long start = activeJob.StartedAtEpochMs;
        long end = activeJob.FinishesAtEpochMs;
        float progress = end > start ? Mathf.Clamp01((now - start) / (float)(end - start)) : 1f;
        jobFill.anchorMax = new Vector2(progress, 1f);
        float secondsLeft = Mathf.Max(0f, (end - now) / 1000f);
        string what = $"{activeJob.Output?.Quantity ?? 0} {activeJob.Output?.Name}";
        jobText.text = secondsLeft > 0f ? $"Crafting {what}  ·  {FormatDuration(secondsLeft)} left" : $"Finishing {what}...";
        cancelButton.interactable = !cancelling;
        cancelLabel.text = cancelling ? "..." : "Cancel";
    }

    private async void CancelJob()
    {
        if (activeJob == null || cancelling) return;
        cancelling = true;
        ShowJob();
        try
        {
            await CraftingClient.Cancel();
            if (this == null) return;
            statusText.color = mutedColor;
            statusText.text = "Crafting cancelled. Materials returned.";
            activeJob = null;
        }
        catch (Exception exception)
        {
            Debug.LogError($"[Crafting] Cancel failed: {exception.Message}");
            if (this != null) statusText.text = "Could not cancel.";
        }
        finally
        {
            cancelling = false;
        }
        if (this == null) return;
        Inventory.Instance?.RefreshInventory();
        LoadRecipes();
    }

    private static string FormatDuration(float totalSeconds)
    {
        int seconds = Mathf.CeilToInt(totalSeconds);
        int days = seconds / 86400;
        int hours = seconds % 86400 / 3600;
        int minutes = seconds % 3600 / 60;
        int remainder = seconds % 60;
        if (days > 0) return $"{days}d {hours}h";
        if (hours > 0) return $"{hours}h {minutes:00}m";
        if (minutes > 0) return $"{minutes}m {remainder:00}s";
        return $"{remainder}s";
    }

    private void ShowDetail()
    {
        RecipeDto recipe = SelectedRecipe();
        detailRoot.SetActive(recipe != null);
        if (recipe == null) return;

        times = Mathf.Clamp(times, 1, Mathf.Max(1, recipe.Craftable));
        UIUtils.ApplyRarityBackground(detailRarity, recipe.Output.Rarity);
        detailIconKey = LoadIcon(detailRoot, detailIcon, recipe.Output.IconKey, detailIconKey, "detail");
        detailName.text = recipe.Output.Name;
        detailMakes.text = recipe.Output.Graded
            ? $"Makes {recipe.Output.Quantity * times}  ·  Grade follows the materials  ·  Takes {FormatDuration(recipe.Seconds * times)}"
            : $"Makes {recipe.Output.Quantity * times}  ·  Takes {FormatDuration(recipe.Seconds * times)}  ·  You hold {recipe.Output.Held}";

        RecipeItemDto[] inputs = recipe.Inputs ?? new RecipeItemDto[0];
        while (inputRows.Count < inputs.Length) inputRows.Add(BuildInputRow());
        for (int index = 0; index < inputRows.Count; index++)
        {
            InputRow row = inputRows[index];
            bool active = index < inputs.Length;
            row.root.SetActive(active);
            if (!active) continue;
            RecipeItemDto input = inputs[index];
            int needed = input.Quantity * times;
            row.name.text = string.IsNullOrEmpty(input.GradeLabel) ? input.Name : $"{input.Name}  <size=80%><color=#{ColorUtility.ToHtmlStringRGB(mutedColor)}>{input.GradeLabel}</color></size>";
            row.count.text = $"{UIUtils.FormatNumberComma(input.Held)} / {UIUtils.FormatNumberComma(needed)}";
            row.count.color = input.Held >= needed ? haveColor : lackColor;
            UIUtils.ApplyRarityBackground(row.rarity, input.Rarity);
            row.iconKey = LoadIcon(row.root, row.icon, input.IconKey, row.iconKey);
        }

        timesText.text = times.ToString();
        bool forgeBusy = activeJob != null;
        RecipeRequirementDto unmet = recipe.FirstUnmet();
        bool canCraft = unmet == null && recipe.Craftable >= times && !crafting && !forgeBusy;
        craftButton.interactable = canCraft;
        craftButtonLabel.text = unmet != null
            ? $"Needs {unmet.Label} {unmet.Level}"
            : forgeBusy ? "Forge busy" : crafting ? "Starting..." : times > 1 ? $"Craft x{times}" : "Craft";
    }

    private void SetTimes(int value)
    {
        RecipeDto recipe = SelectedRecipe();
        if (recipe == null) return;
        times = Mathf.Clamp(value, 1, Mathf.Max(1, recipe.Craftable));
        ShowDetail();
    }

    private async void CraftSelected()
    {
        RecipeDto recipe = SelectedRecipe();
        if (recipe == null || crafting) return;
        crafting = true;
        ShowDetail();
        try
        {
            CraftingJobDto job = await CraftingClient.Craft(recipe.Key, times);
            if (this == null) return;
            activeJob = job;
            statusText.color = haveColor;
            statusText.text = job != null
                ? $"Started {job.Output?.Quantity} {recipe.Output.Name}."
                : "Started.";
            times = 1;
        }
        catch (ApiException exception)
        {
            if (this == null) return;
            statusText.color = lackColor;
            statusText.text = exception.ErrorCode == CraftingClient.NotEnoughMaterials
                ? "Not enough materials."
                : exception.ErrorCode == CraftingClient.CraftingBusy
                    ? "The forge is already busy."
                    : "Crafting failed.";
        }
        catch (Exception exception)
        {
            Debug.LogError($"[Crafting] Craft {recipe.Key} failed: {exception.Message}");
            if (this == null) return;
            statusText.color = lackColor;
            statusText.text = "Crafting failed.";
        }
        finally
        {
            crafting = false;
        }
        if (this == null) return;
        Inventory.Instance?.RefreshInventory();
        LoadRecipes();
    }

    private string LoadIcon(GameObject owner, Image target, string iconKey, string loadedKey, string slot = "icon")
    {
        if (iconKey == loadedKey && target.sprite != null) return loadedKey;
        AddressableLoader loader = AddressableLoader.For(owner);
        loader.Release(slot);
        target.sprite = null;
        target.enabled = false;
        if (string.IsNullOrEmpty(iconKey)) return iconKey;
        loader.LoadSprite(iconKey, sprite =>
        {
            if (target == null) return;
            target.sprite = sprite;
            target.enabled = sprite != null;
        }, slot);
        return iconKey;
    }

    private void Build()
    {
        font = TMP_Settings.defaultFontAsset;
        RectTransform root = (RectTransform)transform;
        Stretch(root);
        Image backdrop = gameObject.GetComponent<Image>();
        if (backdrop == null) backdrop = gameObject.AddComponent<Image>();
        backdrop.color = backdropColor;

        RectTransform panel = CreateRect("Panel", root);
        panel.anchorMin = panel.anchorMax = new Vector2(0.5f, 0.5f);
        panel.sizeDelta = panelSize;
        panel.gameObject.AddComponent<Image>().color = panelColor;

        TextMeshProUGUI title = CreateText("Title", panel, "Crafting", 44f, textColor, FontStyles.Bold);
        Place(title.rectTransform, new Vector2(0f, 1f), new Vector2(32f, -24f), new Vector2(600f, 60f));

        Button closeButton = CreateButton("Close", panel, "X", sectionColor, 36f);
        Place((RectTransform)closeButton.transform, new Vector2(1f, 1f), new Vector2(-24f, -24f), new Vector2(64f, 64f), new Vector2(1f, 1f));
        closeButton.onClick.AddListener(Close);

        for (int index = 0; index < Categories.Length; index++)
        {
            string tabCategory = Categories[index];
            Button tab = CreateButton($"Tab{CategoryLabels[index]}", panel, CategoryLabels[index], sectionColor, 28f);
            Place((RectTransform)tab.transform, new Vector2(0f, 1f), new Vector2(32f + index * 196f, -100f), new Vector2(184f, 56f));
            tab.onClick.AddListener(() => SelectCategory(tabCategory));
            tabBackgrounds.Add(tab.GetComponent<Image>());
        }

        BuildJobBar(panel);
        BuildList(panel);
        BuildDetail(panel);

        statusText = CreateText("Status", panel, string.Empty, 26f, mutedColor, FontStyles.Normal);
        statusText.alignment = TextAlignmentOptions.Right;
        Place(statusText.rectTransform, new Vector2(1f, 0f), new Vector2(-32f, 24f), new Vector2(640f, 40f), new Vector2(1f, 0f));
    }

    private void BuildJobBar(RectTransform panel)
    {
        jobBar = CreateRect("JobBar", panel);
        Place(jobBar, new Vector2(1f, 1f), new Vector2(-32f, -100f), new Vector2(560f, 56f), new Vector2(1f, 1f));
        jobBar.gameObject.AddComponent<Image>().color = sectionColor;

        Image fill = CreateImage("Fill", jobBar, accentColor * new Color(1f, 1f, 1f, 0.55f));
        jobFill = fill.rectTransform;
        jobFill.anchorMin = Vector2.zero;
        jobFill.anchorMax = new Vector2(0f, 1f);
        jobFill.offsetMin = Vector2.zero;
        jobFill.offsetMax = Vector2.zero;
        fill.raycastTarget = false;

        jobText = CreateText("Text", jobBar, string.Empty, 22f, textColor, FontStyles.Bold);
        jobText.rectTransform.anchorMin = Vector2.zero;
        jobText.rectTransform.anchorMax = Vector2.one;
        jobText.rectTransform.offsetMin = new Vector2(14f, 0f);
        jobText.rectTransform.offsetMax = new Vector2(-124f, 0f);
        jobText.alignment = TextAlignmentOptions.Left;

        cancelButton = CreateButton("Cancel", jobBar, "Cancel", panelColor, 22f);
        Place((RectTransform)cancelButton.transform, new Vector2(1f, 0.5f), new Vector2(-6f, 0f), new Vector2(110f, 44f), new Vector2(1f, 0.5f));
        cancelLabel = cancelButton.GetComponentInChildren<TextMeshProUGUI>();
        cancelButton.onClick.AddListener(CancelJob);

        jobBar.gameObject.SetActive(false);
    }

    private void BuildList(RectTransform panel)
    {
        RectTransform listFrame = CreateRect("RecipeList", panel);
        listFrame.anchorMin = new Vector2(0f, 0f);
        listFrame.anchorMax = new Vector2(0f, 1f);
        listFrame.pivot = new Vector2(0f, 1f);
        listFrame.anchoredPosition = new Vector2(32f, -176f);
        listFrame.sizeDelta = new Vector2(listWidth, -248f);
        listFrame.gameObject.AddComponent<Image>().color = new Color(0f, 0f, 0f, 0.2f);
        listFrame.gameObject.AddComponent<RectMask2D>();
        ScrollRect scroll = listFrame.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.movementType = ScrollRect.MovementType.Clamped;

        listContent = CreateRect("Content", listFrame);
        listContent.anchorMin = new Vector2(0f, 1f);
        listContent.anchorMax = new Vector2(1f, 1f);
        listContent.pivot = new Vector2(0.5f, 1f);
        listContent.sizeDelta = Vector2.zero;
        VerticalLayoutGroup layout = listContent.gameObject.AddComponent<VerticalLayoutGroup>();
        layout.spacing = 8f;
        layout.padding = new RectOffset(8, 8, 8, 8);
        layout.childControlWidth = true;
        layout.childControlHeight = true;
        layout.childForceExpandWidth = true;
        layout.childForceExpandHeight = false;
        ContentSizeFitter fitter = listContent.gameObject.AddComponent<ContentSizeFitter>();
        fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        scroll.content = listContent;
        scroll.viewport = listFrame;

        emptyText = CreateText("Empty", listFrame, "No recipes here yet.", 26f, mutedColor, FontStyles.Italic);
        emptyText.alignment = TextAlignmentOptions.Center;
        Stretch(emptyText.rectTransform);
    }

    private void BuildDetail(RectTransform panel)
    {
        RectTransform detail = CreateRect("Detail", panel);
        detail.anchorMin = new Vector2(0f, 0f);
        detail.anchorMax = new Vector2(1f, 1f);
        detail.offsetMin = new Vector2(32f + listWidth + 32f, 72f);
        detail.offsetMax = new Vector2(-32f, -176f);
        detail.gameObject.AddComponent<Image>().color = sectionColor;
        detailRoot = detail.gameObject;

        detailRarity = CreateImage("Rarity", detail, Color.white);
        Place(detailRarity.rectTransform, new Vector2(0f, 1f), new Vector2(28f, -28f), new Vector2(detailIconSize, detailIconSize));
        detailIcon = CreateImage("Icon", detailRarity.rectTransform, Color.white);
        detailIcon.preserveAspect = true;
        Stretch(detailIcon.rectTransform, 12f);

        detailName = CreateText("Name", detail, string.Empty, 36f, textColor, FontStyles.Bold);
        Place(detailName.rectTransform, new Vector2(0f, 1f), new Vector2(detailIconSize + 56f, -40f), new Vector2(460f, 52f));
        detailMakes = CreateText("Makes", detail, string.Empty, 24f, mutedColor, FontStyles.Normal);
        Place(detailMakes.rectTransform, new Vector2(0f, 1f), new Vector2(detailIconSize + 56f, -100f), new Vector2(460f, 40f));

        TextMeshProUGUI needs = CreateText("NeedsLabel", detail, "Needs", 26f, accentColor, FontStyles.Bold);
        Place(needs.rectTransform, new Vector2(0f, 1f), new Vector2(28f, -detailIconSize - 48f), new Vector2(300f, 36f));

        inputsContent = CreateRect("Inputs", detail);
        inputsContent.anchorMin = new Vector2(0f, 1f);
        inputsContent.anchorMax = new Vector2(1f, 1f);
        inputsContent.pivot = new Vector2(0.5f, 1f);
        inputsContent.anchoredPosition = new Vector2(0f, -detailIconSize - 92f);
        inputsContent.sizeDelta = new Vector2(-56f, 260f);
        VerticalLayoutGroup layout = inputsContent.gameObject.AddComponent<VerticalLayoutGroup>();
        layout.spacing = 8f;
        layout.childControlWidth = true;
        layout.childControlHeight = true;
        layout.childForceExpandWidth = true;
        layout.childForceExpandHeight = false;

        Button minus = CreateButton("Minus", detail, "-", panelColor, 36f);
        Place((RectTransform)minus.transform, new Vector2(0f, 0f), new Vector2(28f, 28f), new Vector2(72f, 72f), Vector2.zero);
        minus.onClick.AddListener(() => SetTimes(times - 1));

        timesText = CreateText("Times", detail, "1", 32f, textColor, FontStyles.Bold);
        timesText.alignment = TextAlignmentOptions.Center;
        Place(timesText.rectTransform, new Vector2(0f, 0f), new Vector2(108f, 28f), new Vector2(96f, 72f), Vector2.zero);

        Button plus = CreateButton("Plus", detail, "+", panelColor, 36f);
        Place((RectTransform)plus.transform, new Vector2(0f, 0f), new Vector2(212f, 28f), new Vector2(72f, 72f), Vector2.zero);
        plus.onClick.AddListener(() => SetTimes(times + 1));

        Button max = CreateButton("Max", detail, "Max", panelColor, 28f);
        Place((RectTransform)max.transform, new Vector2(0f, 0f), new Vector2(300f, 28f), new Vector2(110f, 72f), Vector2.zero);
        max.onClick.AddListener(() => SetTimes(SelectedRecipe()?.Craftable ?? 1));

        craftButton = CreateButton("Craft", detail, "Craft", accentColor, 32f);
        Place((RectTransform)craftButton.transform, new Vector2(1f, 0f), new Vector2(-28f, 28f), new Vector2(240f, 72f), new Vector2(1f, 0f));
        craftButtonLabel = craftButton.GetComponentInChildren<TextMeshProUGUI>();
        craftButtonLabel.color = panelColor;
        craftButton.onClick.AddListener(CraftSelected);
    }

    private RecipeRow BuildRecipeRow()
    {
        RectTransform rowRect = CreateRect("RecipeRow", listContent);
        Image background = rowRect.gameObject.AddComponent<Image>();
        background.color = sectionColor;
        rowRect.gameObject.AddComponent<Button>().targetGraphic = background;
        LayoutElement element = rowRect.gameObject.AddComponent<LayoutElement>();
        element.preferredHeight = rowHeight;
        element.flexibleHeight = 0f;

        Image rarity = CreateImage("Rarity", rowRect, Color.white);
        rarity.raycastTarget = false;
        Place(rarity.rectTransform, new Vector2(0f, 0.5f), new Vector2(10f, 0f), new Vector2(rowIconSize, rowIconSize), new Vector2(0f, 0.5f));
        Image icon = CreateImage("Icon", rarity.rectTransform, Color.white);
        icon.preserveAspect = true;
        icon.raycastTarget = false;
        Stretch(icon.rectTransform, 6f);

        TextMeshProUGUI name = CreateText("Name", rowRect, string.Empty, 26f, textColor, FontStyles.Bold);
        Place(name.rectTransform, new Vector2(0f, 0.5f), new Vector2(rowIconSize + 24f, 14f), new Vector2(listWidth - rowIconSize - 60f, 36f), new Vector2(0f, 0.5f));
        TextMeshProUGUI craftable = CreateText("Craftable", rowRect, string.Empty, 20f, mutedColor, FontStyles.Normal);
        Place(craftable.rectTransform, new Vector2(0f, 0.5f), new Vector2(rowIconSize + 24f, -20f), new Vector2(listWidth - rowIconSize - 60f, 30f), new Vector2(0f, 0.5f));

        return new RecipeRow { root = rowRect.gameObject, background = background, rarity = rarity, icon = icon, name = name, craftable = craftable };
    }

    private InputRow BuildInputRow()
    {
        RectTransform rowRect = CreateRect("InputRow", inputsContent);
        LayoutElement element = rowRect.gameObject.AddComponent<LayoutElement>();
        element.preferredHeight = inputIconSize;
        element.flexibleHeight = 0f;

        Image rarity = CreateImage("Rarity", rowRect, Color.white);
        Place(rarity.rectTransform, new Vector2(0f, 0.5f), Vector2.zero, new Vector2(inputIconSize, inputIconSize), new Vector2(0f, 0.5f));
        Image icon = CreateImage("Icon", rarity.rectTransform, Color.white);
        icon.preserveAspect = true;
        Stretch(icon.rectTransform, 5f);

        TextMeshProUGUI name = CreateText("Name", rowRect, string.Empty, 26f, textColor, FontStyles.Normal);
        Place(name.rectTransform, new Vector2(0f, 0.5f), new Vector2(inputIconSize + 16f, 0f), new Vector2(360f, 40f), new Vector2(0f, 0.5f));
        TextMeshProUGUI count = CreateText("Count", rowRect, string.Empty, 26f, haveColor, FontStyles.Bold);
        count.alignment = TextAlignmentOptions.Right;
        Place(count.rectTransform, new Vector2(1f, 0.5f), Vector2.zero, new Vector2(220f, 40f), new Vector2(1f, 0.5f));

        return new InputRow { root = rowRect.gameObject, rarity = rarity, icon = icon, name = name, count = count };
    }

    private RectTransform CreateRect(string objectName, Transform parent)
    {
        GameObject created = new GameObject(objectName, typeof(RectTransform));
        created.layer = gameObject.layer;
        created.transform.SetParent(parent, false);
        return (RectTransform)created.transform;
    }

    private Image CreateImage(string objectName, Transform parent, Color color)
    {
        Image image = CreateRect(objectName, parent).gameObject.AddComponent<Image>();
        image.color = color;
        return image;
    }

    private TextMeshProUGUI CreateText(string objectName, Transform parent, string value, float size, Color color, FontStyles style)
    {
        TextMeshProUGUI text = CreateRect(objectName, parent).gameObject.AddComponent<TextMeshProUGUI>();
        text.font = font;
        text.text = value;
        text.fontSize = size;
        text.color = color;
        text.fontStyle = style;
        text.alignment = TextAlignmentOptions.Left;
        text.textWrappingMode = TextWrappingModes.NoWrap;
        text.overflowMode = TextOverflowModes.Ellipsis;
        text.richText = true;
        text.raycastTarget = false;
        return text;
    }

    private Button CreateButton(string objectName, Transform parent, string label, Color color, float fontSize)
    {
        Image background = CreateImage(objectName, parent, color);
        Button button = background.gameObject.AddComponent<Button>();
        button.targetGraphic = background;
        TextMeshProUGUI text = CreateText("Label", background.transform, label, fontSize, textColor, FontStyles.Bold);
        text.alignment = TextAlignmentOptions.Center;
        Stretch(text.rectTransform);
        return button;
    }

    private static void Place(RectTransform rect, Vector2 anchor, Vector2 position, Vector2 size)
    {
        Place(rect, anchor, position, size, new Vector2(0f, 1f));
    }

    private static void Place(RectTransform rect, Vector2 anchor, Vector2 position, Vector2 size, Vector2 pivot)
    {
        rect.anchorMin = anchor;
        rect.anchorMax = anchor;
        rect.pivot = pivot;
        rect.anchoredPosition = position;
        rect.sizeDelta = size;
    }

    private static void Stretch(RectTransform rect, float inset = 0f)
    {
        rect.anchorMin = Vector2.zero;
        rect.anchorMax = Vector2.one;
        rect.pivot = new Vector2(0.5f, 0.5f);
        rect.offsetMin = new Vector2(inset, inset);
        rect.offsetMax = new Vector2(-inset, -inset);
    }
}
