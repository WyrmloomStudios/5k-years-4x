using System.Collections.Generic;
using System.IO;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;
using Object = UnityEngine.Object;

public static class ConstructPanelInstaller
{
    private const string PanelPrefabPath = "Assets/Prefabs/UI/Building/KingdomConstructionPanel.prefab";
    private const string CardPrefabPath = "Assets/Prefabs/UI/Building/BuildingCard.prefab";
    private const string CoreScenePath = "Assets/Scenes/Core.unity";
    private const int UiLayer = 5;

    private const float BarHeight = 440f;
    private const float CardWidth = 230f;
    private const float CardHeight = 280f;
    private const float CardGap = 14f;
    private const float IconSize = 96f;
    private const float TitleFontSize = 34f;
    private const float CardFontSize = 24f;
    private const float SmallFontSize = 19f;
    private const float TabWidth = 150f;
    private const float TabHeight = 52f;

    private static readonly Color BarColor = new Color(0.106f, 0.125f, 0.161f, 0.96f);
    private static readonly Color CardColor = new Color(0.137f, 0.165f, 0.208f, 1f);
    private static readonly Color TextColor = new Color(0.925f, 0.894f, 0.824f, 1f);
    private static readonly Color MutedColor = new Color(0.7f, 0.68f, 0.62f, 1f);
    private static readonly Color OkColor = new Color(0.45f, 0.82f, 0.45f, 1f);
    private static readonly string[] Categories = { KingdomConstructPanel.AllCategory, "economy", "war", "craft", "trade", "decoration" };

    [MenuItem("Tools/5KYears/Install Construct Panel Prefab")]
    public static void Install()
    {
        BuildingCard card = BuildCardPrefab();
        BuildPanelPrefab(card);
        ResetSceneInstance();
        AssetDatabase.SaveAssets();
        Debug.Log($"[ConstructPanel] Rebuilt {PanelPrefabPath} and {CardPrefabPath}");
    }

    private static BuildingCard BuildCardPrefab()
    {
        GameObject root = new GameObject("BuildingCard", typeof(RectTransform));
        try
        {
            root.layer = UiLayer;
            RectTransform rect = (RectTransform)root.transform;
            rect.sizeDelta = new Vector2(CardWidth, CardHeight);
            Image background = root.AddComponent<Image>();
            background.color = CardColor;
            Button button = root.AddComponent<Button>();
            button.targetGraphic = background;

            Image icon = Image("Icon", rect, Color.white);
            icon.preserveAspect = true;
            icon.raycastTarget = false;
            Place(icon.rectTransform, new Vector2(0.5f, 1f), new Vector2(0f, -12f), new Vector2(IconSize, IconSize), new Vector2(0.5f, 1f));

            TextMeshProUGUI name = Text("Name", rect, string.Empty, CardFontSize, TextColor, FontStyles.Bold, TextAlignmentOptions.Center);
            Place(name.rectTransform, new Vector2(0.5f, 1f), new Vector2(0f, -IconSize - 18f), new Vector2(CardWidth - 16f, 32f), new Vector2(0.5f, 1f));

            TextMeshProUGUI owned = Text("Owned", rect, string.Empty, SmallFontSize, MutedColor, FontStyles.Normal, TextAlignmentOptions.Center);
            Place(owned.rectTransform, new Vector2(0.5f, 1f), new Vector2(0f, -IconSize - 50f), new Vector2(CardWidth - 16f, 26f), new Vector2(0.5f, 1f));

            TextMeshProUGUI cost = Text("Cost", rect, string.Empty, SmallFontSize, TextColor, FontStyles.Normal, TextAlignmentOptions.Center);
            cost.textWrappingMode = TextWrappingModes.Normal;
            cost.overflowMode = TextOverflowModes.Overflow;
            Place(cost.rectTransform, new Vector2(0.5f, 0f), new Vector2(0f, 44f), new Vector2(CardWidth - 16f, 76f), new Vector2(0.5f, 0f));

            TextMeshProUGUI status = Text("Status", rect, string.Empty, SmallFontSize, OkColor, FontStyles.Bold, TextAlignmentOptions.Center);
            Place(status.rectTransform, new Vector2(0.5f, 0f), new Vector2(0f, 10f), new Vector2(CardWidth - 16f, 28f), new Vector2(0.5f, 0f));

            BuildingCard component = root.AddComponent<BuildingCard>();
            UiBuild.Set(component, "background", background);
            UiBuild.Set(component, "icon", icon);
            UiBuild.Set(component, "button", button);
            UiBuild.Set(component, "nameText", name);
            UiBuild.Set(component, "ownedText", owned);
            UiBuild.Set(component, "costText", cost);
            UiBuild.Set(component, "statusText", status);

            EnsureFolder(Path.GetDirectoryName(CardPrefabPath).Replace('\\', '/'));
            GameObject saved = PrefabUtility.SaveAsPrefabAsset(root, CardPrefabPath);
            return saved.GetComponent<BuildingCard>();
        }
        finally
        {
            Object.DestroyImmediate(root);
        }
    }

    private static void BuildPanelPrefab(BuildingCard cardPrefab)
    {
        bool loadedContents = AssetDatabase.LoadAssetAtPath<GameObject>(PanelPrefabPath) != null;
        GameObject root = loadedContents
            ? PrefabUtility.LoadPrefabContents(PanelPrefabPath)
            : new GameObject("KingdomConstructionPanel", typeof(RectTransform));
        try
        {
            root.layer = UiLayer;
            RectTransform rootRect = (RectTransform)root.transform;
            Stretch(rootRect);
            for (int index = rootRect.childCount - 1; index >= 0; index--)
                Object.DestroyImmediate(rootRect.GetChild(index).gameObject);
            foreach (Component component in root.GetComponents<Component>())
            {
                if (component is Transform || component is KingdomConstructPanel || component is CanvasGroup) continue;
                Object.DestroyImmediate(component);
            }
            if (root.GetComponent<CanvasGroup>() == null) root.AddComponent<CanvasGroup>();
            KingdomConstructPanel panel = root.GetComponent<KingdomConstructPanel>();
            if (panel == null) panel = root.AddComponent<KingdomConstructPanel>();

            RectTransform bar = Rect("Bar", rootRect);
            bar.anchorMin = new Vector2(0f, 0f);
            bar.anchorMax = new Vector2(1f, 0f);
            bar.pivot = new Vector2(0.5f, 0f);
            bar.anchoredPosition = Vector2.zero;
            bar.sizeDelta = new Vector2(0f, BarHeight);
            bar.gameObject.AddComponent<Image>().color = BarColor;

            TextMeshProUGUI title = Text("Title", bar, "Build", TitleFontSize, TextColor, FontStyles.Bold, TextAlignmentOptions.Left);
            Place(title.rectTransform, new Vector2(0f, 1f), new Vector2(28f, -16f), new Vector2(200f, 48f), new Vector2(0f, 1f));

            Button close = Button("Close", bar, "X", CardColor, 28f, out _);
            Place((RectTransform)close.transform, new Vector2(1f, 1f), new Vector2(-20f, -14f), new Vector2(52f, 52f), new Vector2(1f, 1f));

            RectTransform tabsRow = Rect("Tabs", bar);
            Place(tabsRow, new Vector2(0f, 1f), new Vector2(160f, -14f), new Vector2(900f, TabHeight), new Vector2(0f, 1f));
            HorizontalLayoutGroup tabLayout = tabsRow.gameObject.AddComponent<HorizontalLayoutGroup>();
            tabLayout.spacing = 10f;
            tabLayout.childControlWidth = false;
            tabLayout.childControlHeight = true;
            tabLayout.childForceExpandWidth = false;
            tabLayout.childForceExpandHeight = true;
            tabLayout.childAlignment = TextAnchor.MiddleLeft;
            foreach (string category in Categories)
            {
                Button tabButton = Button($"Tab{TitleCase(category)}", tabsRow, TitleCase(category), CardColor, CardFontSize, out TextMeshProUGUI label);
                ((RectTransform)tabButton.transform).sizeDelta = new Vector2(TabWidth, TabHeight);
                tabButton.gameObject.AddComponent<LayoutElement>().preferredWidth = TabWidth;
                ConstructTab tab = tabButton.gameObject.AddComponent<ConstructTab>();
                UiBuild.Set(tab, "background", tabButton.GetComponent<Image>());
                UiBuild.Set(tab, "button", tabButton);
                UiBuild.Set(tab, "label", label);
                SerializedObject serializedTab = new SerializedObject(tab);
                serializedTab.FindProperty("category").stringValue = category;
                serializedTab.ApplyModifiedPropertiesWithoutUndo();
            }

            RectTransform viewport = Rect("Viewport", bar);
            viewport.anchorMin = new Vector2(0f, 0f);
            viewport.anchorMax = new Vector2(1f, 1f);
            viewport.offsetMin = new Vector2(20f, 50f);
            viewport.offsetMax = new Vector2(-20f, -86f);
            viewport.gameObject.AddComponent<RectMask2D>();
            ScrollRect scroll = viewport.gameObject.AddComponent<ScrollRect>();
            scroll.vertical = false;
            scroll.movementType = ScrollRect.MovementType.Clamped;

            RectTransform cards = Rect("Cards", viewport);
            cards.anchorMin = new Vector2(0f, 0f);
            cards.anchorMax = new Vector2(0f, 1f);
            cards.pivot = new Vector2(0f, 0.5f);
            cards.anchoredPosition = Vector2.zero;
            cards.sizeDelta = new Vector2(0f, 0f);
            ContentSizeFitter fitter = cards.gameObject.AddComponent<ContentSizeFitter>();
            fitter.horizontalFit = ContentSizeFitter.FitMode.PreferredSize;
            fitter.verticalFit = ContentSizeFitter.FitMode.Unconstrained;
            HorizontalLayoutGroup cardLayout = cards.gameObject.AddComponent<HorizontalLayoutGroup>();
            cardLayout.spacing = CardGap;
            cardLayout.padding = new RectOffset(4, 4, 4, 4);
            cardLayout.childControlWidth = false;
            cardLayout.childControlHeight = false;
            cardLayout.childForceExpandWidth = false;
            cardLayout.childForceExpandHeight = false;
            cardLayout.childAlignment = TextAnchor.MiddleLeft;
            scroll.content = cards;
            scroll.viewport = viewport;

            TextMeshProUGUI status = Text("Status", bar, string.Empty, SmallFontSize, MutedColor, FontStyles.Normal, TextAlignmentOptions.Left);
            Place(status.rectTransform, new Vector2(0f, 0f), new Vector2(28f, 12f), new Vector2(1200f, 32f), new Vector2(0f, 0f));

            UiBuild.Set(panel, "closeButton", close);
            UiBuild.Set(panel, "tabsRow", tabsRow);
            UiBuild.Set(panel, "cardsContent", cards);
            UiBuild.Set(panel, "cardPrefab", cardPrefab);
            UiBuild.Set(panel, "statusText", status);

            EnsureFolder(Path.GetDirectoryName(PanelPrefabPath).Replace('\\', '/'));
            PrefabUtility.SaveAsPrefabAsset(root, PanelPrefabPath);
        }
        finally
        {
            if (loadedContents) PrefabUtility.UnloadPrefabContents(root);
            else Object.DestroyImmediate(root);
        }
    }

    private static void ResetSceneInstance()
    {
        GameObject prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PanelPrefabPath);
        Scene scene = EditorSceneManager.OpenScene(CoreScenePath, OpenSceneMode.Single);
        bool changed = false;
        foreach (GameObject sceneRoot in scene.GetRootGameObjects())
        {
            foreach (KingdomConstructPanel instance in sceneRoot.GetComponentsInChildren<KingdomConstructPanel>(true))
            {
                if (PrefabUtility.GetCorrespondingObjectFromSource(instance.gameObject) != prefab) continue;
                RectTransform rect = (RectTransform)instance.transform;
                PrefabUtility.RevertObjectOverride(rect, InteractionMode.AutomatedAction);
                Stretch(rect);
                changed = true;
            }
        }
        if (!changed) return;
        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
    }

    private static void Stretch(RectTransform rect)
    {
        rect.anchorMin = Vector2.zero;
        rect.anchorMax = Vector2.one;
        rect.pivot = new Vector2(0.5f, 0.5f);
        rect.anchoredPosition = Vector2.zero;
        rect.sizeDelta = Vector2.zero;
        rect.localScale = Vector3.one;
    }

    private static RectTransform Rect(string name, Transform parent)
    {
        GameObject created = new GameObject(name, typeof(RectTransform));
        created.layer = UiLayer;
        created.transform.SetParent(parent, false);
        return (RectTransform)created.transform;
    }

    private static Image Image(string name, Transform parent, Color color)
    {
        Image image = Rect(name, parent).gameObject.AddComponent<Image>();
        image.color = color;
        return image;
    }

    private static TextMeshProUGUI Text(string name, Transform parent, string value, float size, Color color, FontStyles style, TextAlignmentOptions alignment)
    {
        TextMeshProUGUI text = Rect(name, parent).gameObject.AddComponent<TextMeshProUGUI>();
        text.font = TMP_Settings.defaultFontAsset;
        text.text = value;
        text.fontSize = size;
        text.color = color;
        text.fontStyle = style;
        text.alignment = alignment;
        text.textWrappingMode = TextWrappingModes.NoWrap;
        text.overflowMode = TextOverflowModes.Ellipsis;
        text.richText = true;
        text.raycastTarget = false;
        return text;
    }

    private static Button Button(string name, Transform parent, string label, Color color, float fontSize, out TextMeshProUGUI text)
    {
        Image background = Image(name, parent, color);
        Button button = background.gameObject.AddComponent<Button>();
        button.targetGraphic = background;
        text = Text("Label", background.transform, label, fontSize, TextColor, FontStyles.Bold, TextAlignmentOptions.Center);
        Stretch(text.rectTransform);
        return button;
    }

    private static void Place(RectTransform rect, Vector2 anchor, Vector2 position, Vector2 size, Vector2 pivot)
    {
        rect.anchorMin = anchor;
        rect.anchorMax = anchor;
        rect.pivot = pivot;
        rect.anchoredPosition = position;
        rect.sizeDelta = size;
    }

    private static string TitleCase(string value)
    {
        if (string.IsNullOrEmpty(value)) return value;
        return char.ToUpperInvariant(value[0]) + value.Substring(1);
    }

    private static void EnsureFolder(string folder)
    {
        if (AssetDatabase.IsValidFolder(folder)) return;
        string parent = Path.GetDirectoryName(folder)?.Replace('\\', '/');
        if (!string.IsNullOrEmpty(parent)) EnsureFolder(parent);
        AssetDatabase.CreateFolder(parent, Path.GetFileName(folder));
    }
}
