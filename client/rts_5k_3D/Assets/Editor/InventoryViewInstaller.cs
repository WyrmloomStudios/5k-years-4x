using System.IO;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

public static class InventoryViewInstaller
{
    private const string PrefabPath = "Assets/Prefabs/UI/Inventory/Inventory.prefab";
    private const string PanelsName = "Panels";
    private const string TopName = "Top";
    private const string PickerName = "TargetPicker";
    private const string StalePoolPath = "Pools/InventoryItemButtonObjects";
    private const float TopHeight = 110f;

    private static readonly string[] TabLabels = { "All", "Resources", "Speed-ups", "Equipment", "Materials", "Medals", "Other" };
    private static readonly Color TitleGold = new Color(0.91f, 0.77f, 0.42f, 1f);

    [MenuItem("Tools/5KYears/Install Inventory View")]
    public static void Install()
    {
        GameObject root = PrefabUtility.LoadPrefabContents(PrefabPath);
        try
        {
            if (root.GetComponent<Inventory>() == null) throw new InvalidDataException($"{PrefabPath} has no Inventory on its root");

            foreach (string obsolete in new[] { PanelsName, PickerName })
            {
                Transform existing = root.transform.Find(obsolete);
                if (existing != null) Object.DestroyImmediate(existing.gameObject);
            }

            InventoryView view = root.GetComponent<InventoryView>();
            if (view == null) view = root.AddComponent<InventoryView>();

            GameObject panels = UiBuild.Node(root, PanelsName);
            UiBuild.Stretch(panels, 0f, 0f, 0f, root.transform.Find(TopName) != null ? TopHeight : 0f);
            HorizontalLayoutGroup row = UiBuild.Row(panels, 24f, 40);
            row.childForceExpandHeight = true;

            BuildTabs(panels, view);
            BuildGrid(panels, view);
            BuildDetail(panels, view);
            BuildPicker(root, view);

            PrefabUtility.SaveAsPrefabAsset(root, PrefabPath);
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }

        RemoveStalePool();
        AssetDatabase.SaveAssets();
        Debug.Log($"[InventoryView] Rebuilt {PrefabPath}");
    }

    private static void BuildTabs(GameObject panels, InventoryView view)
    {
        GameObject tabs = UiBuild.Node(panels, "Tabs");
        UiBuild.Background(tabs, UiBuild.Inset);
        UiBuild.Column(tabs, 12f, 16);
        UiBuild.Size(tabs, 320f);

        Button[] buttons = new Button[TabLabels.Length];
        Image[] backgrounds = new Image[TabLabels.Length];
        for (int index = 0; index < TabLabels.Length; index++)
        {
            Button tab = UiBuild.Button(tabs, $"Tab{TabLabels[index]}", TabLabels[index], UiBuild.Raised, UiBuild.Parchment, -1f, 76f);
            TextMeshProUGUI label = tab.GetComponentInChildren<TextMeshProUGUI>();
            label.fontSize = 30f;
            label.alignment = TextAlignmentOptions.MidlineLeft;
            UiBuild.Stretch(label.gameObject, 28f, 4f, 12f, 4f);
            buttons[index] = tab;
            backgrounds[index] = tab.GetComponent<Image>();
        }
        UiBuild.SetArray(view, "tabButtons", buttons);
        UiBuild.SetArray(view, "tabBackgrounds", backgrounds);
    }

    private static void BuildGrid(GameObject panels, InventoryView view)
    {
        GameObject grid = UiBuild.Node(panels, "Grid");
        UiBuild.Background(grid, UiBuild.Inset);
        UiBuild.Size(grid, -1f, -1f, 1f);

        ScrollRect scroll = grid.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 40f;

        GameObject viewport = UiBuild.Node(grid, "Viewport");
        UiBuild.Stretch(viewport, 12f, 12f, 12f, 12f);
        viewport.AddComponent<RectMask2D>();
        viewport.AddComponent<Image>().color = new Color(0f, 0f, 0f, 0f);

        GameObject content = UiBuild.Node(viewport, "Content");
        RectTransform contentRect = content.GetComponent<RectTransform>();
        contentRect.anchorMin = new Vector2(0f, 1f);
        contentRect.anchorMax = new Vector2(1f, 1f);
        contentRect.pivot = new Vector2(0.5f, 1f);
        contentRect.offsetMin = Vector2.zero;
        contentRect.offsetMax = Vector2.zero;
        GridLayoutGroup layout = content.AddComponent<GridLayoutGroup>();
        layout.cellSize = new Vector2(150f, 150f);
        layout.spacing = new Vector2(14f, 14f);
        layout.padding = new RectOffset(6, 6, 6, 6);
        layout.childAlignment = TextAnchor.UpperLeft;
        UiBuild.FitHeight(content);

        scroll.viewport = viewport.GetComponent<RectTransform>();
        scroll.content = contentRect;

        InventoryTile template = BuildTile(content);

        TextMeshProUGUI empty = UiBuild.Text(grid, "EmptyText", "Nothing here yet.", 30f, UiBuild.Muted, TextAlignmentOptions.Center);
        UiBuild.Stretch(empty.gameObject);

        UiBuild.Set(view, "gridContent", content.transform);
        UiBuild.Set(view, "tileTemplate", template);
        UiBuild.Set(view, "gridScroll", scroll);
        UiBuild.Set(view, "emptyText", empty);
    }

    private static InventoryTile BuildTile(GameObject content)
    {
        GameObject tile = UiBuild.Node(content, "TileTemplate");
        InventoryTile component = tile.AddComponent<InventoryTile>();

        GameObject selected = UiBuild.Node(tile, "Selected");
        UiBuild.Background(selected, UiBuild.Bronze);
        UiBuild.Stretch(selected, -5f, -5f, -5f, -5f);
        selected.GetComponent<Image>().raycastTarget = false;
        selected.SetActive(false);

        GameObject background = UiBuild.Node(tile, "Background");
        Image backgroundImage = UiBuild.Background(background, UiBuild.Raised);
        UiBuild.Stretch(background);
        Button button = tile.AddComponent<Button>();
        button.targetGraphic = backgroundImage;

        GameObject icon = UiBuild.Node(tile, "Icon");
        Image iconImage = icon.AddComponent<Image>();
        iconImage.preserveAspect = true;
        iconImage.raycastTarget = false;
        UiBuild.Stretch(icon, 16f, 22f, 16f, 10f);

        TextMeshProUGUI pack = UiBuild.Text(tile, "Pack", "10K", 30f, Color.white, TextAlignmentOptions.Center);
        pack.fontStyle = FontStyles.Bold;
        pack.outlineWidth = 0.2f;
        pack.outlineColor = new Color32(0, 0, 0, 220);
        UiBuild.Stretch(pack.gameObject, 6f, 34f, 6f, 70f);

        TextMeshProUGUI count = UiBuild.Text(tile, "Count", "1", 24f, UiBuild.Parchment, TextAlignmentOptions.BottomRight);
        count.outlineWidth = 0.2f;
        count.outlineColor = new Color32(0, 0, 0, 220);
        UiBuild.Stretch(count.gameObject, 8f, 4f, 10f, 100f);

        UiBuild.Set(component, "button", button);
        UiBuild.Set(component, "background", backgroundImage);
        UiBuild.Set(component, "icon", iconImage);
        UiBuild.Set(component, "packLabel", pack);
        UiBuild.Set(component, "countLabel", count);
        UiBuild.Set(component, "selectedFrame", selected);
        return component;
    }

    private static void BuildDetail(GameObject panels, InventoryView view)
    {
        GameObject detailColumn = UiBuild.Node(panels, "Detail");
        UiBuild.Background(detailColumn, UiBuild.Panel);
        UiBuild.Size(detailColumn, 620f);

        GameObject detail = UiBuild.Node(detailColumn, "Content");
        UiBuild.Stretch(detail);
        VerticalLayoutGroup layout = UiBuild.Column(detail, 16f, 24);
        layout.childForceExpandHeight = false;

        TextMeshProUGUI title = UiBuild.Text(detail, "Title", "Item", 36f, TitleGold, TextAlignmentOptions.Center);
        title.fontStyle = FontStyles.Bold;
        UiBuild.Size(title.gameObject, -1f, 56f, 1f);

        GameObject iconBackground = UiBuild.Node(detail, "IconBackground");
        Image iconBackgroundImage = UiBuild.Background(iconBackground, UiBuild.Raised);
        UiBuild.Size(iconBackground, -1f, 280f, 1f);
        GameObject icon = UiBuild.Node(iconBackground, "Icon");
        Image iconImage = icon.AddComponent<Image>();
        iconImage.preserveAspect = true;
        iconImage.raycastTarget = false;
        UiBuild.Stretch(icon, 40f, 30f, 40f, 30f);

        TextMeshProUGUI description = UiBuild.Text(detail, "Description", "", 28f, UiBuild.Parchment, TextAlignmentOptions.TopLeft);
        description.textWrappingMode = TextWrappingModes.Normal;
        description.overflowMode = TextOverflowModes.Overflow;
        UiBuild.Size(description.gameObject, -1f, -1f, 1f, 1f);

        GameObject quantityRow = UiBuild.Node(detail, "QuantityRow");
        HorizontalLayoutGroup quantityLayout = UiBuild.Row(quantityRow, 12f);
        quantityLayout.childAlignment = TextAnchor.MiddleCenter;
        quantityLayout.childForceExpandHeight = false;
        LayoutElement quantityRowSize = UiBuild.Size(quantityRow, -1f, 48f, 1f);
        quantityRowSize.minHeight = 48f;
        Button minus = UiBuild.Button(quantityRow, "Minus", "-", UiBuild.Raised, UiBuild.Parchment, 48f, 44f);
        Slider slider = BuildSlider(quantityRow);
        Button plus = UiBuild.Button(quantityRow, "Plus", "+", UiBuild.Raised, UiBuild.Parchment, 48f, 44f);
        TMP_InputField quantityInput = UiBuild.InputField(quantityRow, "QuantityInput", "1", 44f);
        UiBuild.Size(quantityInput.gameObject, 110f, 44f);
        quantityInput.contentType = TMP_InputField.ContentType.IntegerNumber;
        quantityInput.characterLimit = 5;
        quantityInput.textComponent.alignment = TextAlignmentOptions.Center;
        ((TextMeshProUGUI)quantityInput.placeholder).alignment = TextAlignmentOptions.Center;
        quantityInput.pointSize = 26f;
        TextMeshProUGUI quantityMax = UiBuild.Text(quantityRow, "QuantityMax", "/1", 26f, UiBuild.Parchment, TextAlignmentOptions.MidlineLeft);
        UiBuild.Size(quantityMax.gameObject, 100f, 44f);

        Button use = UiBuild.Button(detail, "UseButton", "Use", UiBuild.Bronze, UiBuild.OnBronze, -1f, 84f);
        TextMeshProUGUI useLabel = use.GetComponentInChildren<TextMeshProUGUI>();
        useLabel.fontSize = 34f;
        UiBuild.Size(use.gameObject, -1f, 84f, 1f);

        UiBuild.Set(view, "detailRoot", detail);
        UiBuild.Set(view, "detailTitle", title);
        UiBuild.Set(view, "detailIconBackground", iconBackgroundImage);
        UiBuild.Set(view, "detailIcon", iconImage);
        UiBuild.Set(view, "detailDescription", description);
        UiBuild.Set(view, "quantityRow", quantityRow);
        UiBuild.Set(view, "minusButton", minus);
        UiBuild.Set(view, "plusButton", plus);
        UiBuild.Set(view, "quantitySlider", slider);
        UiBuild.Set(view, "quantityInput", quantityInput);
        UiBuild.Set(view, "quantityMaxText", quantityMax);
        UiBuild.Set(view, "useButton", use);
        UiBuild.Set(view, "useButtonLabel", useLabel);
    }

    private static Slider BuildSlider(GameObject parent)
    {
        GameObject sliderObject = DefaultControls.CreateSlider(new DefaultControls.Resources());
        sliderObject.name = "Slider";
        sliderObject.layer = parent.layer;
        sliderObject.transform.SetParent(parent.transform, false);
        UiBuild.Size(sliderObject, -1f, 24f, 1f);
        foreach (Image image in sliderObject.GetComponentsInChildren<Image>(true))
        {
            image.sprite = UiBuild.Rounded;
            image.type = Image.Type.Sliced;
            UiBuild.ApplyCornerRadius(image);
            image.color = image.name == "Fill" ? UiBuild.Bronze : image.name == "Handle" ? UiBuild.Parchment : UiBuild.Inset;
        }
        return sliderObject.GetComponent<Slider>();
    }

    private static void BuildPicker(GameObject root, InventoryView view)
    {
        GameObject picker = UiBuild.Node(root, PickerName);
        UiBuild.Stretch(picker);
        picker.AddComponent<Image>().color = new Color(0f, 0f, 0f, 0.6f);
        InventoryTargetPicker component = picker.AddComponent<InventoryTargetPicker>();

        GameObject panel = UiBuild.Node(picker, "Panel");
        RectTransform panelRect = panel.GetComponent<RectTransform>();
        panelRect.anchorMin = panelRect.anchorMax = new Vector2(0.5f, 0.5f);
        panelRect.sizeDelta = new Vector2(760f, 680f);
        UiBuild.Background(panel, UiBuild.Panel);
        UiBuild.Column(panel, 14f, 24);

        TextMeshProUGUI title = UiBuild.Text(panel, "Title", "Choose a target", 32f, TitleGold, TextAlignmentOptions.Center);
        title.fontStyle = FontStyles.Bold;
        UiBuild.Size(title.gameObject, -1f, 52f, 1f);

        Transform list = UiBuild.ScrollList(panel, "Options", 0f, 10f);
        Button option = UiBuild.Button(list.gameObject, "OptionTemplate", "Option", UiBuild.Raised, UiBuild.Parchment, -1f, 72f);
        TextMeshProUGUI optionLabel = option.GetComponentInChildren<TextMeshProUGUI>();
        optionLabel.fontSize = 26f;
        optionLabel.alignment = TextAlignmentOptions.MidlineLeft;
        UiBuild.Stretch(optionLabel.gameObject, 20f, 4f, 20f, 4f);

        TextMeshProUGUI empty = UiBuild.Text(panel, "EmptyText", "", 26f, UiBuild.Muted, TextAlignmentOptions.Center);
        empty.textWrappingMode = TextWrappingModes.Normal;
        UiBuild.Size(empty.gameObject, -1f, 48f, 1f);

        Button close = UiBuild.Button(panel, "CloseButton", "Cancel", UiBuild.Raised, UiBuild.Parchment, -1f, 64f);
        UiBuild.Size(close.gameObject, -1f, 64f, 1f);

        UiBuild.Set(component, "titleText", title);
        UiBuild.Set(component, "optionList", list);
        UiBuild.Set(component, "optionTemplate", option);
        UiBuild.Set(component, "emptyText", empty);
        UiBuild.Set(component, "closeButton", close);
        UiBuild.Set(view, "targetPicker", component);
        picker.SetActive(false);
    }

    private static void RemoveStalePool()
    {
        for (int index = 0; index < SceneManager.sceneCount; index++)
        {
            Scene scene = SceneManager.GetSceneAt(index);
            if (!scene.isLoaded) continue;
            foreach (GameObject sceneRoot in scene.GetRootGameObjects())
            {
                Transform stale = sceneRoot.name == "Pools"
                    ? sceneRoot.transform.Find(StalePoolPath.Substring("Pools/".Length))
                    : null;
                if (stale == null) continue;
                Object.DestroyImmediate(stale.gameObject);
                EditorSceneManager.MarkSceneDirty(scene);
                Debug.Log($"[InventoryView] Removed stale {StalePoolPath} from {scene.name}; save the scene to keep it");
            }
        }
    }
}
