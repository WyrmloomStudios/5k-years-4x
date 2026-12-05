using System.IO;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

public static class MarchActionRingInstaller
{
    private const string PrefabPath = "Assets/Prefabs/UI/Commander/Marching/MarchActionRing.prefab";
    private const string ScenePath = "Assets/Scenes/Core.unity";
    private const string OverlayName = "MarchActionRing";
    private const string ParentName = "SafeArea";
    private const string RetiredHudName = "FormationHud";
    private static readonly string[] RetiredPrefabPaths =
    {
        "Assets/Prefabs/UI/Commander/Marching/FormationHud.prefab",
        "Assets/Prefabs/UI/MarchDetailPanel.prefab",
    };

    private const float ActionSize = 72f;
    private static readonly Vector2 EmoteChipSize = new Vector2(104f, 40f);
    private static readonly Color IdleColor = new Color(0.106f, 0.125f, 0.161f, 0.92f);

    [MenuItem("Tools/5KYears/Install March Action Ring")]
    public static void Install()
    {
        GameObject prefab = BuildPrefab();

        Scene scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
        Transform parent = FindParent(scene);
        if (parent == null)
            throw new InvalidDataException($"[MarchActionRing] {ParentName} not found under UICanvas in {ScenePath}");

        foreach (string retired in new[] { OverlayName, RetiredHudName })
        {
            Transform existing = parent.Find(retired);
            if (existing != null) Object.DestroyImmediate(existing.gameObject);
        }

        GameObject instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab, parent);
        instance.name = OverlayName;
        instance.transform.SetAsFirstSibling();
        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);

        foreach (string retiredPath in RetiredPrefabPaths)
            if (AssetDatabase.LoadAssetAtPath<Object>(retiredPath) != null) AssetDatabase.DeleteAsset(retiredPath);
        AssetDatabase.SaveAssets();
        Debug.Log($"[MarchActionRing] Installed under {parent.name} in {ScenePath}");
    }

    private static Transform FindParent(Scene scene)
    {
        foreach (GameObject sceneRoot in scene.GetRootGameObjects())
        {
            if (sceneRoot.name != "UICanvas") continue;
            Transform safeArea = sceneRoot.transform.Find(ParentName);
            return safeArea != null ? safeArea : sceneRoot.transform;
        }
        return null;
    }

    private static GameObject BuildPrefab()
    {
        GameObject overlay = new GameObject(OverlayName, typeof(RectTransform));
        overlay.layer = LayerMask.NameToLayer("UI");
        UiBuild.Stretch(overlay);

        GameObject bubbles = UiBuild.Node(overlay, "EmoteBubbles");
        UiBuild.Stretch(bubbles);
        RectTransform bubbleTemplate = BuildBubbleTemplate(bubbles);
        MarchEmoteBubbles bubbleLayer = bubbles.AddComponent<MarchEmoteBubbles>();
        UiBuild.Set(bubbleLayer, "bubbleTemplate", bubbleTemplate);

        GameObject ringNode = UiBuild.Node(overlay, "Ring");
        RectTransform ring = Centered(ringNode, Vector2.zero);

        GameObject emoteArcNode = UiBuild.Node(ringNode, "EmoteArc");
        RectTransform emoteArc = Centered(emoteArcNode, Vector2.zero);
        Button emoteTemplate = BuildEmoteChip(emoteArcNode);

        Button recall = BuildAction(ringNode, "Recall", "RECALL", out Image _, out TextMeshProUGUI _);
        Button formation = BuildAction(ringNode, "Formation", "SPEAR\nWALL", out Image formationBackground, out TextMeshProUGUI formationLabel);
        Button stance = BuildAction(ringNode, "Stance", "BLOCKADE", out Image stanceBackground, out TextMeshProUGUI stanceLabel);
        Button emote = BuildAction(ringNode, "Emote", "EMOTE", out Image emoteBackground, out TextMeshProUGUI _);

        TextMeshProUGUI status = UiBuild.Text(ringNode, "StatusText", "", 22f, UiBuild.Parchment, TextAlignmentOptions.Center);
        RectTransform statusRect = Centered(status.gameObject, new Vector2(320f, 36f));
        statusRect.anchoredPosition = new Vector2(0f, -70f);
        status.fontStyle = FontStyles.Bold;

        MarchActionRing actionRing = overlay.AddComponent<MarchActionRing>();
        UiBuild.Set(actionRing, "ring", ring);
        UiBuild.Set(actionRing, "recallButton", recall);
        UiBuild.Set(actionRing, "formationButton", formation);
        UiBuild.Set(actionRing, "formationBackground", formationBackground);
        UiBuild.Set(actionRing, "formationLabel", formationLabel);
        UiBuild.Set(actionRing, "stanceButton", stance);
        UiBuild.Set(actionRing, "stanceBackground", stanceBackground);
        UiBuild.Set(actionRing, "stanceLabel", stanceLabel);
        UiBuild.Set(actionRing, "emoteButton", emote);
        UiBuild.Set(actionRing, "emoteBackground", emoteBackground);
        UiBuild.Set(actionRing, "emoteArc", emoteArc);
        UiBuild.Set(actionRing, "emoteTemplate", emoteTemplate);
        UiBuild.Set(actionRing, "statusText", status);

        emoteTemplate.gameObject.SetActive(false);
        emoteArcNode.SetActive(false);
        status.gameObject.SetActive(false);
        ringNode.SetActive(false);

        Directory.CreateDirectory(Path.GetDirectoryName(PrefabPath)!);
        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(overlay, PrefabPath);
        Object.DestroyImmediate(overlay);
        Debug.Log($"[MarchActionRing] Built prefab {PrefabPath}");
        return prefab;
    }

    private static Button BuildAction(GameObject parent, string name, string labelText, out Image background, out TextMeshProUGUI label)
    {
        GameObject node = UiBuild.Node(parent, name);
        Centered(node, new Vector2(ActionSize, ActionSize));

        GameObject rim = UiBuild.Node(node, "Rim");
        UiBuild.Stretch(rim, -3f, -3f, -3f, -3f);
        Circle(UiBuild.Background(rim, UiBuild.Bronze), ActionSize + 6f).raycastTarget = false;

        GameObject fill = UiBuild.Node(node, "Fill");
        UiBuild.Stretch(fill);
        background = Circle(UiBuild.Background(fill, IdleColor), ActionSize);

        Button button = node.AddComponent<Button>();
        button.targetGraphic = background;

        GameObject iconNode = UiBuild.Node(node, "Icon");
        Centered(iconNode, new Vector2(44f, 44f));
        Image icon = iconNode.AddComponent<Image>();
        icon.preserveAspect = true;
        icon.raycastTarget = false;
        icon.enabled = false;

        label = UiBuild.Text(node, "Label", labelText, 14f, UiBuild.Parchment, TextAlignmentOptions.Center);
        UiBuild.Stretch(label.gameObject, 8f, 8f, 8f, 8f);
        label.fontStyle = FontStyles.Bold;
        label.textWrappingMode = TextWrappingModes.Normal;
        label.overflowMode = TextOverflowModes.Overflow;
        return button;
    }

    private static Button BuildEmoteChip(GameObject parent)
    {
        GameObject node = UiBuild.Node(parent, "EmoteTemplate");
        Centered(node, EmoteChipSize);
        Image background = UiBuild.Background(node, UiBuild.Raised);
        Button button = node.AddComponent<Button>();
        button.targetGraphic = background;
        TextMeshProUGUI label = UiBuild.Text(node, "Label", "Hello!", 18f, UiBuild.Parchment, TextAlignmentOptions.Center);
        UiBuild.Stretch(label.gameObject, 8f, 4f, 8f, 4f);
        label.fontStyle = FontStyles.Bold;
        return button;
    }

    private static RectTransform BuildBubbleTemplate(GameObject parent)
    {
        GameObject node = UiBuild.Node(parent, "BubbleTemplate");
        RectTransform rect = node.GetComponent<RectTransform>();
        rect.anchorMin = new Vector2(0.5f, 0.5f);
        rect.anchorMax = new Vector2(0.5f, 0.5f);
        rect.pivot = new Vector2(0.5f, 0f);
        Image background = UiBuild.Background(node, UiBuild.Panel);
        background.raycastTarget = false;
        HorizontalLayoutGroup layout = UiBuild.Row(node, 0f);
        layout.padding = new RectOffset(18, 18, 8, 8);
        layout.childAlignment = TextAnchor.MiddleCenter;
        ContentSizeFitter fitter = node.AddComponent<ContentSizeFitter>();
        fitter.horizontalFit = ContentSizeFitter.FitMode.PreferredSize;
        fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        CanvasGroup group = node.AddComponent<CanvasGroup>();
        group.blocksRaycasts = false;
        group.interactable = false;
        TextMeshProUGUI label = UiBuild.Text(node, "Label", "Hello!", 28f, UiBuild.Parchment, TextAlignmentOptions.Center);
        label.fontStyle = FontStyles.Bold;
        label.overflowMode = TextOverflowModes.Overflow;
        return rect;
    }

    private static RectTransform Centered(GameObject node, Vector2 size)
    {
        RectTransform rect = node.GetComponent<RectTransform>();
        rect.anchorMin = new Vector2(0.5f, 0.5f);
        rect.anchorMax = new Vector2(0.5f, 0.5f);
        rect.pivot = new Vector2(0.5f, 0.5f);
        rect.anchoredPosition = Vector2.zero;
        rect.sizeDelta = size;
        return rect;
    }

    private static Image Circle(Image image, float diameter)
    {
        float border = image.sprite != null ? image.sprite.border.x : 0f;
        if (border > 0f) image.pixelsPerUnitMultiplier = border / (diameter * 0.5f);
        return image;
    }
}
