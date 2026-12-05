using System.Collections.Generic;
using System.IO;
using TMPro;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

public static class BuildingPrefabInstaller
{
    public const string CorePrefabPath = "Assets/Prefabs/Buildings/BuildingCore.prefab";
    public const string BodyName = "Body";
    private const string PivotName = "InfoPanelPivot";
    private const string VariantFolder = "Assets/Prefabs/Buildings/City";
    private const int UiLayer = 5;
    private const float CanvasScale = 0.01f;
    private static readonly Vector2 PanelSize = new Vector2(340f, 190f);

    private struct VariantShape
    {
        public string Path;
        public Vector3 Scale;
        public Material Material;
    }

    [MenuItem("Tools/5KYears/Install Building Prefabs")]
    public static void Install()
    {
        List<VariantShape> variants = CaptureVariants();
        InstallCore();
        foreach (VariantShape variant in variants) ApplyVariant(variant);
        AssetDatabase.SaveAssets();
        Debug.Log($"[BuildingPrefab] Core restructured with a {BodyName} child, info panel installed, {variants.Count} variants re-shaped");
    }

    public static Transform BodyOf(GameObject root)
    {
        Transform body = root.transform.Find(BodyName);
        return body != null ? body : root.transform;
    }

    private static List<VariantShape> CaptureVariants()
    {
        GameObject core = AssetDatabase.LoadAssetAtPath<GameObject>(CorePrefabPath);
        if (core == null) throw new InvalidDataException($"{CorePrefabPath} not found");

        HashSet<string> paths = new HashSet<string>();
        foreach (string guid in AssetDatabase.FindAssets("t:BuildingDefinition"))
        {
            BuildingDefinition definition = AssetDatabase.LoadAssetAtPath<BuildingDefinition>(AssetDatabase.GUIDToAssetPath(guid));
            if (definition?.Prefabs == null) continue;
            foreach (FactionPrefab entry in definition.Prefabs)
                if (entry.Prefab != null) paths.Add(AssetDatabase.GetAssetPath(entry.Prefab));
        }
        if (AssetDatabase.IsValidFolder(VariantFolder))
            foreach (string guid in AssetDatabase.FindAssets("t:Prefab", new[] { VariantFolder }))
                paths.Add(AssetDatabase.GUIDToAssetPath(guid));

        List<VariantShape> shapes = new List<VariantShape>();
        foreach (string path in paths)
        {
            if (path == CorePrefabPath) continue;
            GameObject asset = AssetDatabase.LoadAssetAtPath<GameObject>(path);
            if (asset == null || PrefabUtility.GetCorrespondingObjectFromSource(asset) != core) continue;

            GameObject root = PrefabUtility.LoadPrefabContents(path);
            try
            {
                Transform body = BodyOf(root);
                MeshRenderer meshRenderer = body.GetComponent<MeshRenderer>();
                Vector3 scale = body == root.transform ? root.transform.localScale : Vector3.Scale(root.transform.localScale, body.localScale);
                shapes.Add(new VariantShape { Path = path, Scale = scale, Material = meshRenderer != null ? meshRenderer.sharedMaterial : null });
            }
            finally
            {
                PrefabUtility.UnloadPrefabContents(root);
            }
        }
        return shapes;
    }

    private static void InstallCore()
    {
        GameObject root = PrefabUtility.LoadPrefabContents(CorePrefabPath);
        try
        {
            BuildingSelectable selectable = root.GetComponent<BuildingSelectable>();
            if (selectable == null) throw new InvalidDataException($"{CorePrefabPath} has no BuildingSelectable");

            MoveMeshToBody(root);
            foreach (Billboard billboard in root.GetComponentsInChildren<Billboard>(true)) SetScreenAligned(billboard);
            foreach (Canvas plate in root.GetComponentsInChildren<Canvas>(true))
                if (plate.renderMode == RenderMode.WorldSpace && plate.transform.parent == root.transform) plate.transform.localScale = Vector3.one;

            Transform existing = root.transform.Find(PivotName);
            if (existing != null) Object.DestroyImmediate(existing.gameObject);

            GameObject pivot = new GameObject(PivotName);
            pivot.transform.SetParent(root.transform, false);
            SetScreenAligned(pivot.AddComponent<Billboard>());

            BuildingInfoPanel panel = BuildPanel(pivot);
            UiBuild.Set(selectable, "infoPanel", panel);
            UiBuild.Set(selectable, "panelPrefab", null);
            PrefabUtility.SaveAsPrefabAsset(root, CorePrefabPath);
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }
    }

    private static void MoveMeshToBody(GameObject root)
    {
        MeshFilter filter = root.GetComponent<MeshFilter>();
        if (filter == null) return;
        MeshRenderer meshRenderer = root.GetComponent<MeshRenderer>();
        BoxCollider collider = root.GetComponent<BoxCollider>();

        GameObject body = new GameObject(BodyName);
        body.layer = root.layer;
        body.transform.SetParent(root.transform, false);
        body.transform.localScale = root.transform.localScale;
        root.transform.localScale = Vector3.one;

        body.AddComponent<MeshFilter>().sharedMesh = filter.sharedMesh;
        if (meshRenderer != null) body.AddComponent<MeshRenderer>().sharedMaterials = meshRenderer.sharedMaterials;
        if (collider != null)
        {
            BoxCollider bodyCollider = body.AddComponent<BoxCollider>();
            bodyCollider.center = collider.center;
            bodyCollider.size = collider.size;
            Object.DestroyImmediate(collider);
        }
        if (meshRenderer != null) Object.DestroyImmediate(meshRenderer);
        Object.DestroyImmediate(filter);
        body.transform.SetAsFirstSibling();
    }

    private static void ApplyVariant(VariantShape variant)
    {
        GameObject root = PrefabUtility.LoadPrefabContents(variant.Path);
        try
        {
            Transform body = root.transform.Find(BodyName);
            if (body == null) return;
            root.transform.localScale = Vector3.one;
            body.localScale = variant.Scale;
            MeshRenderer meshRenderer = body.GetComponent<MeshRenderer>();
            if (meshRenderer != null && variant.Material != null) meshRenderer.sharedMaterial = variant.Material;
            foreach (Canvas plate in root.GetComponentsInChildren<Canvas>(true))
                if (plate.renderMode == RenderMode.WorldSpace && plate.transform.parent == root.transform) plate.transform.localScale = Vector3.one;
            PrefabUtility.SaveAsPrefabAsset(root, variant.Path);
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }
    }

    private static void SetScreenAligned(Billboard billboard)
    {
        SerializedObject serialized = new SerializedObject(billboard);
        serialized.FindProperty("mode").enumValueIndex = (int)Billboard.BillboardMode.ScreenAligned;
        serialized.ApplyModifiedPropertiesWithoutUndo();
    }

    private static BuildingInfoPanel BuildPanel(GameObject pivot)
    {
        GameObject canvasObject = new GameObject("InfoPanel", typeof(RectTransform));
        canvasObject.layer = UiLayer;
        canvasObject.transform.SetParent(pivot.transform, false);
        RectTransform canvasRect = canvasObject.GetComponent<RectTransform>();
        canvasRect.sizeDelta = PanelSize;
        canvasRect.pivot = new Vector2(0.5f, 0f);
        canvasRect.localScale = Vector3.one * CanvasScale;
        Canvas canvas = canvasObject.AddComponent<Canvas>();
        canvas.renderMode = RenderMode.WorldSpace;
        canvas.sortingOrder = 20;
        canvasObject.AddComponent<GraphicRaycaster>();
        BuildingInfoPanel panel = canvasObject.AddComponent<BuildingInfoPanel>();

        GameObject frame = UiBuild.Node(canvasObject, "Frame");
        UiBuild.Stretch(frame);
        UiBuild.Background(frame, UiBuild.Panel);
        UiBuild.Column(frame, 8f, 14);

        GameObject header = UiBuild.Node(frame, "Header");
        UiBuild.Row(header, 10f);
        UiBuild.Size(header, -1f, 34f, 1f);
        TextMeshProUGUI name = UiBuild.Text(header, "Name", "Building", 26f, UiBuild.Parchment);
        name.fontStyle = FontStyles.Bold;
        UiBuild.Size(name.gameObject, -1f, -1f, 1f);
        TextMeshProUGUI level = UiBuild.Text(header, "Level", "Lv. 1", 20f, UiBuild.Bronze, TextAlignmentOptions.MidlineRight);
        level.fontStyle = FontStyles.Bold;
        UiBuild.Size(level.gameObject, 90f);

        TextMeshProUGUI state = UiBuild.Text(frame, "State", "Next: Lv. 2", 18f, UiBuild.Muted);
        UiBuild.Size(state.gameObject, -1f, 24f, 1f);

        GameObject buttons = UiBuild.Node(frame, "Buttons");
        UiBuild.Row(buttons, 10f);
        UiBuild.Size(buttons, -1f, 52f, 1f);
        Button upgrade = UiBuild.Button(buttons, "UpgradeButton", "Upgrade", UiBuild.Bronze, UiBuild.OnBronze, -1f, 52f);
        UiBuild.Size(upgrade.gameObject, -1f, 52f, 1f);
        Button move = UiBuild.Button(buttons, "MoveButton", "Move", UiBuild.Bronze, UiBuild.OnBronze, -1f, 52f);
        UiBuild.Size(move.gameObject, -1f, 52f, 1f);
        Button destroy = UiBuild.Button(buttons, "DestroyButton", "Destroy", UiBuild.Raised, UiBuild.Parchment, -1f, 52f);
        UiBuild.Size(destroy.gameObject, -1f, 52f, 1f);

        UiBuild.Set(panel, "canvas", canvas);
        UiBuild.Set(panel, "nameText", name);
        UiBuild.Set(panel, "levelText", level);
        UiBuild.Set(panel, "stateText", state);
        UiBuild.Set(panel, "upgradeButton", upgrade);
        UiBuild.Set(panel, "moveButton", move);
        UiBuild.Set(panel, "destroyButton", destroy);

        canvasObject.SetActive(false);
        return panel;
    }
}
