using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

public static class AllianceBuildingInstaller
{
    private const string FlagPrefabPath = "Assets/Prefabs/AllianceFlag.prefab";
    private const string BannerMaterialPath = "Assets/Materials/AllianceFlagBanner.mat";
    private const string PoleMaterialPath = "Assets/Materials/AllianceFlagPole.mat";
    private const string NameplateUxmlPath = "Assets/UI/World/AllianceBuildingNameplate.uxml";
    private const string BannerUxmlPath = "Assets/UI/Alliance/FlagPlacementBanner.uxml";
    private const string ActionsPanelPrefabPath = "Assets/Prefabs/UI/AllianceBuildingPanel.prefab";
    private const string BuildMenuPrefabPath = "Assets/Prefabs/UI/BuildMenu.prefab";
    private const string OldActionsPanelPrefabPath = "Assets/Prefabs/UI/AllianceBuildingActions.prefab";
    private const string HudPanelSettingsPath = "Assets/UI/Chat/ChatPanelSettings.asset";
    private const string ManagerName = "AllianceBuildingManager";
    private const string LayerName = "AllianceBuildingLayer";

    [MenuItem("Tools/5KYears/Install Alliance Buildings")]
    public static void Install()
    {
        GameObject flagPrefab = EnsureFlagPrefab();
        PanelSettings worldPanelSettings = KingdomNameplateInstaller.EnsurePanelSettings();
        VisualTreeAsset nameplateTree = LoadTree(NameplateUxmlPath);
        VisualTreeAsset bannerTree = LoadTree(BannerUxmlPath);
        PanelSettings hudPanelSettings = AssetDatabase.LoadAssetAtPath<PanelSettings>(HudPanelSettingsPath);
        if (hudPanelSettings == null) Debug.LogWarning($"[AllianceBuildings] Missing {HudPanelSettingsPath}; run Install Chat Window first for the placement banner");

        AlliancePanelInstaller.InstallBuildingsOnly();

        NodeManager nodeManager = null;
        foreach (NodeManager candidate in Object.FindObjectsByType<NodeManager>(FindObjectsInactive.Include, FindObjectsSortMode.None))
        {
            Scene candidateScene = candidate.gameObject.scene;
            if (candidateScene.IsValid() && candidateScene.isLoaded) { nodeManager = candidate; break; }
        }
        if (nodeManager == null)
        {
            Debug.LogWarning("[AllianceBuildings] No NodeManager in any loaded scene; open WorldMap and run this again");
            AssetDatabase.SaveAssets();
            return;
        }

        Scene scene = nodeManager.gameObject.scene;
        Transform managerParent = nodeManager.transform.parent;
        AllianceBuildingManager manager = Object.FindFirstObjectByType<AllianceBuildingManager>(FindObjectsInactive.Include);
        if (manager == null)
        {
            GameObject managerObject = new GameObject(ManagerName);
            managerObject.transform.SetParent(managerParent, false);
            manager = managerObject.AddComponent<AllianceBuildingManager>();
            managerObject.AddComponent<FlagPlacer>();
        }
        if (manager.GetComponent<FlagPlacer>() == null) manager.gameObject.AddComponent<FlagPlacer>();
        if (manager.GetComponent<MapLongPressHandler>() == null) manager.gameObject.AddComponent<MapLongPressHandler>();

        Transform nodeLayer = new SerializedObject(nodeManager).FindProperty("nodeLayer").objectReferenceValue as Transform;
        Transform layerParent = nodeLayer != null ? nodeLayer.parent : managerParent;
        Transform buildingLayer = layerParent != null ? layerParent.Find(LayerName) : null;
        if (buildingLayer == null)
        {
            GameObject layerObject = new GameObject(LayerName);
            layerObject.transform.SetParent(layerParent, false);
            buildingLayer = layerObject.transform;
        }

        Object viewportCamera = new SerializedObject(nodeManager).FindProperty("viewportCamera").objectReferenceValue;
        UiBuild.Set(manager, "viewportCamera", viewportCamera);
        UiBuild.Set(manager, "buildingLayer", buildingLayer);
        UiBuild.Set(manager, "flagPrefab", flagPrefab);
        UiBuild.Set(manager, "worldPanelSettings", worldPanelSettings);
        UiBuild.Set(manager, "nameplateTree", nameplateTree);
        UiBuild.Set(manager, "hudPanelSettings", hudPanelSettings);
        UiBuild.Set(manager, "bannerTree", bannerTree);
        UiBuild.Set(manager, "actionsPanelPrefab", EnsureActionsPanelPrefab());
        UiBuild.Set(manager, "buildMenuPrefab", EnsureBuildMenuPrefab());

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        AssetDatabase.SaveAssets();
        Debug.Log($"[AllianceBuildings] Installed {ManagerName} into {scene.name} with flag prefab {FlagPrefabPath}");
    }

    private static VisualTreeAsset LoadTree(string path)
    {
        VisualTreeAsset tree = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>(path);
        if (tree == null) throw new InvalidDataException($"Missing {path}");
        return tree;
    }

    private static GameObject EnsureFlagPrefab()
    {
        GameObject existing = AssetDatabase.LoadAssetAtPath<GameObject>(FlagPrefabPath);
        if (existing != null) return existing;

        Material poleMaterial = EnsureMaterial(PoleMaterialPath, new Color(0.22f, 0.2f, 0.18f));
        Material bannerMaterial = EnsureMaterial(BannerMaterialPath, UiBuild.Bronze);

        GameObject root = new GameObject("AllianceFlag");
        root.layer = LayerMask.NameToLayer("Selectable");
        BoxCollider collider = root.AddComponent<BoxCollider>();
        collider.center = new Vector3(0.3f, 1.6f, 0f);
        collider.size = new Vector3(1.8f, 3.2f, 0.8f);

        GameObject pole = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        pole.name = "Pole";
        Object.DestroyImmediate(pole.GetComponent<Collider>());
        pole.transform.SetParent(root.transform, false);
        pole.transform.localPosition = new Vector3(0f, 1.6f, 0f);
        pole.transform.localScale = new Vector3(0.12f, 1.6f, 0.12f);
        pole.GetComponent<Renderer>().sharedMaterial = poleMaterial;

        GameObject banner = GameObject.CreatePrimitive(PrimitiveType.Cube);
        banner.name = "Banner";
        Object.DestroyImmediate(banner.GetComponent<Collider>());
        banner.transform.SetParent(root.transform, false);
        banner.transform.localPosition = new Vector3(0.66f, 2.6f, 0f);
        banner.transform.localScale = new Vector3(1.2f, 0.8f, 0.06f);
        banner.GetComponent<Renderer>().sharedMaterial = bannerMaterial;

        GameObject finial = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        finial.name = "Finial";
        Object.DestroyImmediate(finial.GetComponent<Collider>());
        finial.transform.SetParent(root.transform, false);
        finial.transform.localPosition = new Vector3(0f, 3.3f, 0f);
        finial.transform.localScale = new Vector3(0.28f, 0.28f, 0.28f);
        finial.GetComponent<Renderer>().sharedMaterial = bannerMaterial;

        root.AddComponent<AllianceBuildingMarker>();

        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(root, FlagPrefabPath);
        Object.DestroyImmediate(root);
        return prefab;
    }

    private static readonly Color Steel = new Color(0.231f, 0.431f, 0.659f, 1f);
    private static readonly Color War = new Color(0.62f, 0.16f, 0.14f, 1f);
    private static readonly Color Leather = new Color(0.16f, 0.13f, 0.11f, 1f);
    private static readonly Color BronzeDim = new Color(0.557f, 0.404f, 0.188f, 1f);

    private static GameObject EnsureActionsPanelPrefab()
    {
        if (AssetDatabase.LoadAssetAtPath<Object>(OldActionsPanelPrefabPath) != null) AssetDatabase.DeleteAsset(OldActionsPanelPrefabPath);
        if (AssetDatabase.LoadAssetAtPath<Object>(ActionsPanelPrefabPath) != null) AssetDatabase.DeleteAsset(ActionsPanelPrefabPath);

        const float headerHeight = 34f;
        const float mainHeight = 100f;
        const float barHeight = 10f;
        const float actionsHeight = 50f;
        const float rowSpacing = 8f;
        const int bodyPadding = 14;
        float cardHeight = bodyPadding * 2 + headerHeight + mainHeight + barHeight + actionsHeight + rowSpacing * 3;

        GameObject root = NewWorldPanelRoot("AllianceBuildingPanel", 560f, cardHeight);
        root.GetComponent<UnityEngine.UI.Image>().color = BronzeDim;
        UiBuild.Column(root, rowSpacing, bodyPadding);

        GameObject backdrop = UiBuild.Node(root, "Backdrop");
        UiBuild.Stretch(backdrop, 3f, 3f, 3f, 3f);
        UnityEngine.UI.Image backdropImage = UiBuild.Background(backdrop, Leather);
        backdropImage.raycastTarget = false;
        backdrop.AddComponent<UnityEngine.UI.LayoutElement>().ignoreLayout = true;
        backdrop.transform.SetAsFirstSibling();

        GameObject body = root;

        GameObject header = UiBuild.Node(body, "Header");
        UiBuild.Row(header, 10f).childForceExpandHeight = false;
        UiBuild.Size(header, -1f, headerHeight, -1f, 0f);
        GameObject chip = UiBuild.Node(header, "TypeChip");
        UiBuild.Background(chip, UiBuild.Inset);
        UiBuild.Size(chip, 170f, 30f);
        TMPro.TextMeshProUGUI chipText = UiBuild.Text(chip, "Label", "ALLIANCE FLAG", 15f, UiBuild.Bronze, TMPro.TextAlignmentOptions.Center);
        chipText.fontStyle = TMPro.FontStyles.Bold;
        chipText.characterSpacing = 4f;
        UiBuild.Stretch(chipText.gameObject, 8f, 2f, 8f, 2f);
        TMPro.TextMeshProUGUI coords = UiBuild.Text(header, "Coords", "X: 0   Y: 0", 18f, UiBuild.Muted, TMPro.TextAlignmentOptions.Center);
        UiBuild.Size(coords.gameObject, -1f, 30f, 1f);

        GameObject main = UiBuild.Node(body, "Main");
        UiBuild.Row(main, 16f).childForceExpandHeight = false;
        UiBuild.Size(main, -1f, mainHeight, -1f, 0f);

        GameObject emblem = UiBuild.Node(main, "Emblem");
        UiBuild.Size(emblem, 100f, 100f, -1f, 0f);
        UnityEngine.UI.Image emblemRing = emblem.AddComponent<UnityEngine.UI.Image>();
        emblemRing.sprite = AssetDatabase.LoadAssetAtPath<Sprite>("Assets/UI/Basic/Hex.png");
        emblemRing.color = UiBuild.Bronze;
        emblemRing.preserveAspect = true;
        GameObject emblemInner = UiBuild.Node(emblem, "Inner");
        UiBuild.Stretch(emblemInner, 10f, 10f, 10f, 10f);
        UnityEngine.UI.Image emblemFill = emblemInner.AddComponent<UnityEngine.UI.Image>();
        emblemFill.sprite = emblemRing.sprite;
        emblemFill.color = UiBuild.Inset;
        emblemFill.preserveAspect = true;
        GameObject emblemIconObject = UiBuild.Node(emblemInner, "Icon");
        UiBuild.Stretch(emblemIconObject, 18f, 18f, 18f, 18f);
        UnityEngine.UI.Image emblemIcon = emblemIconObject.AddComponent<UnityEngine.UI.Image>();
        emblemIcon.sprite = AssetDatabase.LoadAssetAtPath<Sprite>("Assets/UI/Basic/star4-4.png");
        emblemIcon.color = UiBuild.Bronze;
        emblemIcon.preserveAspect = true;
        emblemIcon.raycastTarget = false;

        GameObject info = UiBuild.Node(main, "Info");
        UiBuild.Column(info, 0f, 0);
        UiBuild.Size(info, -1f, 100f, 1f, 0f);
        TMPro.TextMeshProUGUI title = UiBuild.Text(info, "Title", "Alliance Flag", 28f, UiBuild.Bronze);
        title.fontStyle = TMPro.FontStyles.Bold;
        UiBuild.Size(title.gameObject, -1f, 34f, -1f, 0f);
        TMPro.TextMeshProUGUI progressValue = StatRow(info, "Progress", "Building progress", "0%");
        TMPro.TextMeshProUGUI timeValue = StatRow(info, "Time", "Time left", "0s");
        TMPro.TextMeshProUGUI ownerValue = StatRow(info, "Owner", "Owner", "[TAG] Alliance");

        GameObject progressRow = UiBuild.Node(body, "ProgressBar");
        UiBuild.Size(progressRow, -1f, barHeight, -1f, 0f);
        UiBuild.Background(progressRow, UiBuild.Inset);
        GameObject fillObject = UiBuild.Node(progressRow, "Fill");
        UiBuild.Stretch(fillObject);
        UnityEngine.UI.Image fill = UiBuild.Background(fillObject, UiBuild.Bronze);
        fill.type = UnityEngine.UI.Image.Type.Filled;
        fill.fillMethod = UnityEngine.UI.Image.FillMethod.Horizontal;
        fill.fillAmount = 0f;

        GameObject actions = UiBuild.Node(body, "Actions");
        UnityEngine.UI.HorizontalLayoutGroup actionsRow = UiBuild.Row(actions, 12f);
        actionsRow.childAlignment = TextAnchor.MiddleCenter;
        actionsRow.childForceExpandHeight = false;
        UiBuild.Size(actions, -1f, actionsHeight, -1f, 0f);
        UnityEngine.UI.Button reinforce = WarButton(actions, "ReinforceButton", "REINFORCE", Steel);
        UnityEngine.UI.Button recall = WarButton(actions, "RecallButton", "RECALL", BronzeDim);
        UnityEngine.UI.Button attack = WarButton(actions, "AttackButton", "ATTACK", War);

        AllianceBuildingPanel panel = root.AddComponent<AllianceBuildingPanel>();
        UiBuild.Set(panel, "typeChipText", chipText);
        UiBuild.Set(panel, "coordsText", coords);
        UiBuild.Set(panel, "emblemImage", emblemIcon);
        UiBuild.Set(panel, "titleText", title);
        UiBuild.Set(panel, "progressValue", progressValue);
        UiBuild.Set(panel, "timeValue", timeValue);
        UiBuild.Set(panel, "ownerValue", ownerValue);
        UiBuild.Set(panel, "progressFill", fill);
        UiBuild.Set(panel, "reinforceButton", reinforce);
        UiBuild.Set(panel, "recallButton", recall);
        UiBuild.Set(panel, "attackButton", attack);

        SetLayerRecursive(root, LayerMask.NameToLayer("Selectable"));
        Directory.CreateDirectory(Path.GetDirectoryName(ActionsPanelPrefabPath)!);
        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(root, ActionsPanelPrefabPath);
        Object.DestroyImmediate(root);
        return prefab;
    }

    private static TMPro.TextMeshProUGUI StatRow(GameObject parent, string name, string label, string value)
    {
        GameObject row = UiBuild.Node(parent, name);
        UiBuild.Row(row, 8f).childForceExpandHeight = false;
        UiBuild.Size(row, -1f, 22f, -1f, 0f);
        TMPro.TextMeshProUGUI labelText = UiBuild.Text(row, "Label", label, 17f, UiBuild.Muted);
        UiBuild.Size(labelText.gameObject, -1f, 22f, 1f);
        TMPro.TextMeshProUGUI valueText = UiBuild.Text(row, "Value", value, 17f, UiBuild.Parchment, TMPro.TextAlignmentOptions.MidlineRight);
        valueText.fontStyle = TMPro.FontStyles.Bold;
        UiBuild.Size(valueText.gameObject, 200f, 22f);
        return valueText;
    }

    private static UnityEngine.UI.Button WarButton(GameObject parent, string name, string label, Color fill)
    {
        UnityEngine.UI.Button button = UiBuild.Button(parent, name, label, fill, UiBuild.Parchment, 160f, 44f);
        TMPro.TextMeshProUGUI text = button.GetComponentInChildren<TMPro.TextMeshProUGUI>();
        if (text != null)
        {
            text.fontSize = 19f;
            text.characterSpacing = 3f;
        }
        return button;
    }

    private static GameObject EnsureBuildMenuPrefab()
    {
        if (AssetDatabase.LoadAssetAtPath<Object>(BuildMenuPrefabPath) != null) AssetDatabase.DeleteAsset(BuildMenuPrefabPath);

        const float menuHeight = 12 * 2 + 34f + 22f + 92f + 40f + 6f * 3;
        GameObject root = NewWorldPanelRoot("BuildMenu", 380f, menuHeight);
        UiBuild.Column(root, 6f, 12);

        TMPro.TextMeshProUGUI title = UiBuild.Text(root, "Title", "Build here", 24f, UiBuild.Parchment);
        UiBuild.Size(title.gameObject, -1f, 34f);
        TMPro.TextMeshProUGUI coords = UiBuild.Text(root, "Coords", "X: 0  Y: 0", 16f, UiBuild.Muted);
        UiBuild.Size(coords.gameObject, -1f, 22f);

        GameObject option = UiBuild.Node(root, "FlagOption");
        UiBuild.Background(option, UiBuild.Raised);
        UiBuild.Column(option, 2f, 10);
        UiBuild.Size(option, -1f, 92f);
        UnityEngine.UI.Button flagButton = option.AddComponent<UnityEngine.UI.Button>();
        flagButton.targetGraphic = option.GetComponent<UnityEngine.UI.Image>();
        TMPro.TextMeshProUGUI flagName = UiBuild.Text(option, "Name", "Alliance Flag", 20f, UiBuild.Bronze);
        UiBuild.Size(flagName.gameObject, -1f, 28f);
        TMPro.TextMeshProUGUI flagDetail = UiBuild.Text(option, "Detail", "2h base build, faster with troops", 15f, UiBuild.Muted);
        flagDetail.textWrappingMode = TMPro.TextWrappingModes.Normal;
        UiBuild.Size(flagDetail.gameObject, -1f, 42f);

        UnityEngine.UI.Button cancel = UiBuild.Button(root, "CancelButton", "Cancel", UiBuild.Raised, UiBuild.Parchment, 356f, 40f);

        BuildMenu menu = root.AddComponent<BuildMenu>();
        UiBuild.Set(menu, "coordsText", coords);
        UiBuild.Set(menu, "flagButton", flagButton);
        UiBuild.Set(menu, "flagDetailText", flagDetail);
        UiBuild.Set(menu, "cancelButton", cancel);

        SetLayerRecursive(root, LayerMask.NameToLayer("Selectable"));
        Directory.CreateDirectory(Path.GetDirectoryName(BuildMenuPrefabPath)!);
        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(root, BuildMenuPrefabPath);
        Object.DestroyImmediate(root);
        return prefab;
    }

    private static GameObject NewWorldPanelRoot(string name, float width, float height)
    {
        GameObject root = new GameObject(name, typeof(RectTransform));
        Canvas canvas = root.AddComponent<Canvas>();
        canvas.renderMode = RenderMode.WorldSpace;
        root.AddComponent<UnityEngine.UI.GraphicRaycaster>();
        root.AddComponent<WorldSpacePanel>();
        UiBuild.Background(root, UiBuild.Panel);
        RectTransform rect = root.GetComponent<RectTransform>();
        rect.sizeDelta = new Vector2(width, height);
        rect.pivot = new Vector2(0.5f, 0f);
        root.transform.localScale = Vector3.one * 0.01f;
        return root;
    }

    private static void SetLayerRecursive(GameObject target, int layer)
    {
        target.layer = layer;
        foreach (Transform child in target.transform) SetLayerRecursive(child.gameObject, layer);
    }

    private static Material EnsureMaterial(string path, Color color)
    {
        Material material = AssetDatabase.LoadAssetAtPath<Material>(path);
        if (material != null) return material;

        Shader shader = Shader.Find("Universal Render Pipeline/Lit");
        if (shader == null) shader = Shader.Find("Standard");
        material = new Material(shader);
        if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", color);
        else material.color = color;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        AssetDatabase.CreateAsset(material, path);
        return material;
    }
}
