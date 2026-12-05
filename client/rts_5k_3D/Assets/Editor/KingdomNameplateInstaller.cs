using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

public static class KingdomNameplateInstaller
{
    private const string UxmlPath = "Assets/UI/World/KingdomNameplate.uxml";
    private const string InfoPanelUxmlPath = "Assets/UI/World/KingdomInfoPanel.uxml";
    private const string InfoPanelName = "InfoPanel";
    private static readonly Vector3 InfoPanelLocalPosition = new Vector3(0f, 0f, -4.5f);
    private const string ThemePath = "Assets/UI/World/WorldTheme.tss";
    private const string PanelSettingsPath = "Assets/UI/World/WorldPanelSettings.asset";
    private const string MarkerPrefabPath = "Assets/Prefabs/KingdomMarker.prefab";
    private const string LabelsName = "Labels";
    private const string NameplateName = "Nameplate";
    private const float PixelsPerUnit = 100f;
    private const int ColliderUpdateModeKeep = 1;
    private const int WorldSpaceSizeModeDynamic = 0;
    private const int PivotCenter = 0;
    private const int PivotBottomCenter = (int)Pivot.BottomCenter;
    private const int PivotReferenceSizeLayout = 1;
    private static readonly Vector3 NameplateLocalPosition = new Vector3(0f, 0f, -2.5f);

    [MenuItem("Tools/5KYears/Install Kingdom Nameplate (UI Toolkit)")]
    public static void Install()
    {
        PanelSettings panelSettings = EnsurePanelSettings();
        VisualTreeAsset tree = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>(UxmlPath);
        if (tree == null) throw new InvalidDataException($"Missing {UxmlPath}");
        VisualTreeAsset infoPanelTree = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>(InfoPanelUxmlPath);
        if (infoPanelTree == null) throw new InvalidDataException($"Missing {InfoPanelUxmlPath}");

        GameObject root = PrefabUtility.LoadPrefabContents(MarkerPrefabPath);
        try
        {
            InstallNameplate(root, panelSettings, tree);
            InstallInfoPanel(root, panelSettings, infoPanelTree);
            PrefabUtility.SaveAsPrefabAsset(root, MarkerPrefabPath);
            Debug.Log($"[KingdomNameplate] Installed UI Toolkit nameplate into {MarkerPrefabPath}");
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }
        AssetDatabase.SaveAssets();
    }

    public static PanelSettings EnsurePanelSettings()
    {
        if (!File.Exists(ThemePath))
        {
            File.WriteAllText(ThemePath, "@import url(\"unity-theme://default\");\n");
            AssetDatabase.ImportAsset(ThemePath);
        }
        ThemeStyleSheet theme = AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>(ThemePath);
        if (theme == null) throw new InvalidDataException($"Theme did not import at {ThemePath}");

        PanelSettings settings = AssetDatabase.LoadAssetAtPath<PanelSettings>(PanelSettingsPath);
        if (settings == null)
        {
            settings = ScriptableObject.CreateInstance<PanelSettings>();
            AssetDatabase.CreateAsset(settings, PanelSettingsPath);
        }
        settings.themeStyleSheet = theme;
        settings.renderMode = PanelRenderMode.WorldSpace;

        SerializedObject serialized = new SerializedObject(settings);
        SetFloat(serialized, "m_PixelsPerUnit", PixelsPerUnit);
        SetInt(serialized, "m_ColliderUpdateMode", ColliderUpdateModeKeep);
        serialized.ApplyModifiedPropertiesWithoutUndo();
        EditorUtility.SetDirty(settings);
        return settings;
    }

    private static void SetFloat(SerializedObject serialized, string field, float value)
    {
        SerializedProperty property = serialized.FindProperty(field);
        if (property == null) Debug.LogWarning($"[KingdomNameplate] {serialized.targetObject.GetType().Name} has no field '{field}'");
        else property.floatValue = value;
    }

    private static void SetInt(SerializedObject serialized, string field, int value)
    {
        SerializedProperty property = serialized.FindProperty(field);
        if (property == null) Debug.LogWarning($"[KingdomNameplate] {serialized.targetObject.GetType().Name} has no field '{field}'");
        else property.intValue = value;
    }

    private static void InstallInfoPanel(GameObject root, PanelSettings panelSettings, VisualTreeAsset tree)
    {
        Transform labels = root.transform.Find(LabelsName);
        if (labels == null) throw new InvalidDataException($"{MarkerPrefabPath} has no {LabelsName} child");

        Transform existing = labels.Find(InfoPanelName);
        if (existing != null) Object.DestroyImmediate(existing.gameObject);

        GameObject panelObject = new GameObject(InfoPanelName);
        panelObject.layer = LayerMask.NameToLayer("Ignore Raycast");
        panelObject.transform.SetParent(labels, false);
        panelObject.transform.localPosition = InfoPanelLocalPosition;

        UIDocument document = panelObject.AddComponent<UIDocument>();
        document.panelSettings = panelSettings;
        document.visualTreeAsset = tree;
        SerializedObject serializedDocument = new SerializedObject(document);
        SetInt(serializedDocument, "m_WorldSpaceSizeMode", WorldSpaceSizeModeDynamic);
        SetInt(serializedDocument, "m_Pivot", PivotBottomCenter);
        SetInt(serializedDocument, "m_PivotReferenceSize", PivotReferenceSizeLayout);
        serializedDocument.ApplyModifiedPropertiesWithoutUndo();

        KingdomInfoPanel infoPanel = panelObject.AddComponent<KingdomInfoPanel>();

        KingdomSelectable selectable = root.GetComponent<KingdomSelectable>();
        if (selectable == null) throw new InvalidDataException("KingdomSelectable component missing on the prefab root");
        UiBuild.Set(selectable, "infoPanel", infoPanel);
        UiBuild.Set(selectable, "panelPrefab", null);
    }

    private static void InstallNameplate(GameObject root, PanelSettings panelSettings, VisualTreeAsset tree)
    {
        Transform labels = root.transform.Find(LabelsName);
        if (labels == null) throw new InvalidDataException($"{MarkerPrefabPath} has no {LabelsName} child");

        Transform existing = labels.Find(NameplateName);
        if (existing != null) Object.DestroyImmediate(existing.gameObject);

        GameObject nameplateObject = new GameObject(NameplateName);
        nameplateObject.layer = LayerMask.NameToLayer("Ignore Raycast");
        nameplateObject.transform.SetParent(labels, false);
        nameplateObject.transform.localPosition = NameplateLocalPosition;

        UIDocument document = nameplateObject.AddComponent<UIDocument>();
        document.panelSettings = panelSettings;
        document.visualTreeAsset = tree;
        SerializedObject serializedDocument = new SerializedObject(document);
        SetInt(serializedDocument, "m_WorldSpaceSizeMode", WorldSpaceSizeModeDynamic);
        SetInt(serializedDocument, "m_Pivot", PivotCenter);
        SetInt(serializedDocument, "m_PivotReferenceSize", PivotReferenceSizeLayout);
        serializedDocument.ApplyModifiedPropertiesWithoutUndo();

        KingdomNameplate nameplate = nameplateObject.AddComponent<KingdomNameplate>();

        KingdomMarker marker = root.GetComponent<KingdomMarker>();
        if (marker == null) throw new InvalidDataException("KingdomMarker component missing on the prefab root");
        UiBuild.Set(marker, "nameplate", nameplate);
    }
}
