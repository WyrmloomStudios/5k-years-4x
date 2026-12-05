using System.IO;
using UnityEditor;
using UnityEditor.Events;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;
using UiButton = UnityEngine.UI.Button;

public static class ChatWindowInstaller
{
    private const string UxmlPath = "Assets/UI/Chat/ChatWindow.uxml";
    private const string ThemePath = "Assets/UI/Chat/ChatTheme.tss";
    private const string PanelSettingsPath = "Assets/UI/Chat/ChatPanelSettings.asset";
    private const string PrefabPath = "Assets/Prefabs/UI/Chat/ChatWindow.prefab";
    private const string OldWindowPrefabPath = "Assets/Prefabs/UI/Chat/ExtendedChat.prefab";
    private const string OldRowPrefabPath = "Assets/Prefabs/UI/Chat/ChatRow.prefab";
    private const string OldWindowName = "ExtendedChat";
    private const int ChatPanelSortingOrder = 800;
    private static readonly string[] HudScenePaths = { "Assets/Scenes/Core.unity", "Assets/Scenes/WorldMap.unity" };

    [MenuItem("Tools/5KYears/Install Chat Window (UI Toolkit)")]
    public static void Install()
    {
        PanelSettings panelSettings = EnsurePanelSettings();
        GameObject prefab = EnsurePrefab(panelSettings);
        bool removedOldWindow = InstallIntoOpenScene(prefab);
        if (removedOldWindow) DeleteOldAssets();
        AssetDatabase.SaveAssets();
    }

    private static PanelSettings EnsurePanelSettings()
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
        settings.scaleMode = PanelScaleMode.ScaleWithScreenSize;
        settings.referenceResolution = new Vector2Int(1920, 1080);
        settings.screenMatchMode = PanelScreenMatchMode.MatchWidthOrHeight;
        settings.match = 1f;
        settings.sortingOrder = ChatPanelSortingOrder;
        settings.clearColor = false;
        EditorUtility.SetDirty(settings);
        return settings;
    }

    private static GameObject EnsurePrefab(PanelSettings panelSettings)
    {
        VisualTreeAsset tree = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>(UxmlPath);
        if (tree == null) throw new InvalidDataException($"Missing {UxmlPath}");

        GameObject existing = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath);
        if (existing != null)
        {
            GameObject contents = PrefabUtility.LoadPrefabContents(PrefabPath);
            try
            {
                UIDocument document = contents.GetComponent<UIDocument>();
                document.panelSettings = panelSettings;
                document.visualTreeAsset = tree;
                PrefabUtility.SaveAsPrefabAsset(contents, PrefabPath);
            }
            finally
            {
                PrefabUtility.UnloadPrefabContents(contents);
            }
            return AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath);
        }

        GameObject root = new GameObject("ChatWindow");
        UIDocument created = root.AddComponent<UIDocument>();
        created.panelSettings = panelSettings;
        created.visualTreeAsset = tree;
        root.AddComponent<ChatWindow>();
        GameObject saved = PrefabUtility.SaveAsPrefabAsset(root, PrefabPath);
        Object.DestroyImmediate(root);
        return saved;
    }

    private static bool InstallIntoOpenScene(GameObject prefab)
    {
        Scene scene = SceneManager.GetActiveScene();
        GameObject oldWindow = FindOldWindow(scene);
        bool hadOldWindow = oldWindow != null;

        ChatWindow window = FindInScene<ChatWindow>(scene);
        if (window == null)
        {
            GameObject instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab, scene);
            window = instance.GetComponent<ChatWindow>();
        }

        int rewired = 0;
        if (oldWindow != null)
        {
            foreach (UiButton button in Object.FindObjectsByType<UiButton>(FindObjectsInactive.Include, FindObjectsSortMode.None))
            {
                if (button.gameObject.scene == scene && RewireOpenButton(button, oldWindow, window)) rewired++;
            }
            Object.DestroyImmediate(oldWindow);
        }

        CleanChatManager(scene);
        int hudCanvases = PutHudCanvasesOnOverlay();

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        Debug.Log($"[ChatWindow] Installed into {scene.name}: old window {(hadOldWindow ? "removed" : "not found")}, {rewired} open button(s) rewired, {hudCanvases} HUD canvas(es) put on overlay");
        return hadOldWindow;
    }

    private static T FindInScene<T>(Scene scene) where T : Component
    {
        foreach (T component in Object.FindObjectsByType<T>(FindObjectsInactive.Include, FindObjectsSortMode.None))
        {
            if (component.gameObject.scene == scene) return component;
        }
        return null;
    }

    private static int PutHudCanvasesOnOverlay()
    {
        int touched = 0;
        foreach (string path in HudScenePaths)
        {
            Scene scene = SceneManager.GetSceneByPath(path);
            bool openedHere = false;
            if (!scene.isLoaded)
            {
                if (!File.Exists(path)) continue;
                scene = EditorSceneManager.OpenScene(path, OpenSceneMode.Additive);
                openedHere = true;
            }

            int changed = 0;
            foreach (GameObject rootObject in scene.GetRootGameObjects())
            {
                Canvas canvas = rootObject.GetComponent<Canvas>();
                if (canvas == null || canvas.renderMode == RenderMode.WorldSpace) continue;
                bool belowChat = canvas.sortingOrder < ChatPanelSortingOrder;
                bool aboveChat = canvas.sortingOrder >= 900;
                if (canvas.renderMode == RenderMode.ScreenSpaceOverlay && (belowChat || aboveChat)) continue;
                canvas.renderMode = RenderMode.ScreenSpaceOverlay;
                canvas.worldCamera = null;
                if (!belowChat && !aboveChat) canvas.sortingOrder = ChatPanelSortingOrder - 1;
                EditorUtility.SetDirty(canvas);
                changed++;
            }

            if (changed > 0 && scene != SceneManager.GetActiveScene())
            {
                EditorSceneManager.MarkSceneDirty(scene);
                EditorSceneManager.SaveScene(scene);
            }
            if (openedHere) EditorSceneManager.CloseScene(scene, true);
            touched += changed;
        }
        return touched;
    }

    private static GameObject FindOldWindow(Scene scene)
    {
        foreach (UISlideInLeft slide in Object.FindObjectsByType<UISlideInLeft>(FindObjectsInactive.Include, FindObjectsSortMode.None))
        {
            if (slide.gameObject.scene == scene && slide.gameObject.name == OldWindowName) return slide.gameObject;
        }
        return null;
    }

    private static bool RewireOpenButton(UiButton button, GameObject oldWindow, ChatWindow window)
    {
        bool changed = false;
        for (int index = button.onClick.GetPersistentEventCount() - 1; index >= 0; index--)
        {
            Object target = button.onClick.GetPersistentTarget(index);
            GameObject targetObject = target as GameObject ?? (target as Component)?.gameObject;
            if (targetObject != oldWindow) continue;
            UnityEventTools.RemovePersistentListener(button.onClick, index);
            changed = true;
        }
        if (!changed) return false;
        UnityEventTools.AddPersistentListener(button.onClick, window.Open);
        EditorUtility.SetDirty(button);
        PrefabUtility.RecordPrefabInstancePropertyModifications(button);
        return true;
    }

    private static void CleanChatManager(Scene scene)
    {
        ChatManager manager = FindInScene<ChatManager>(scene);
        if (manager == null) return;
        SerializedObject serialized = new SerializedObject(manager);

        SerializedProperty views = serialized.FindProperty("views");
        if (views != null)
        {
            for (int index = views.arraySize - 1; index >= 0; index--)
            {
                SerializedProperty content = views.GetArrayElementAtIndex(index).FindPropertyRelative("content");
                if (content != null && content.objectReferenceValue == null) views.DeleteArrayElementAtIndex(index);
            }
        }

        SerializedProperty inputField = serialized.FindProperty("inputField");
        if (inputField != null && inputField.objectReferenceValue == null) inputField.objectReferenceInstanceIDValue = 0;

        SerializedProperty extendedPrefab = serialized.FindProperty("extendedItemPrefab");
        if (extendedPrefab != null) extendedPrefab.objectReferenceValue = null;

        serialized.ApplyModifiedPropertiesWithoutUndo();
        PrefabUtility.RecordPrefabInstancePropertyModifications(manager);
    }

    private static void DeleteOldAssets()
    {
        foreach (string path in new[] { OldWindowPrefabPath, OldRowPrefabPath })
        {
            if (AssetDatabase.LoadAssetAtPath<Object>(path) != null) AssetDatabase.DeleteAsset(path);
        }
    }
}
