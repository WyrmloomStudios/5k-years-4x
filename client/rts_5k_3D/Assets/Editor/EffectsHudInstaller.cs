using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

public static class EffectsHudInstaller
{
    private const string PrefabPath = "Assets/Prefabs/UI/Commander/Marching/MarchEffectsHud.prefab";
    private const string ScenePath = "Assets/Scenes/Core.unity";
    private const string HudName = "MarchEffectsHud";
    private const string ParentName = "SafeArea";

    [MenuItem("Tools/5KYears/Install March Effects HUD")]
    public static void Install()
    {
        GameObject prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath) ?? BuildPrefab();

        Scene scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
        Transform parent = FindParent(scene);
        if (parent == null)
        {
            throw new InvalidDataException($"[MarchEffectsHud] {ParentName} not found under UICanvas in {ScenePath}");
        }

        if (parent.Find(HudName) != null)
        {
            Debug.Log($"[MarchEffectsHud] Already installed under {parent.name}");
            return;
        }

        GameObject instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab, parent);
        instance.name = HudName;
        instance.transform.SetAsLastSibling();
        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        Debug.Log($"[MarchEffectsHud] Installed under {parent.name} in {ScenePath}");
    }

    private static Transform FindParent(Scene scene)
    {
        foreach (GameObject root in scene.GetRootGameObjects())
        {
            if (root.name != "UICanvas") continue;
            Transform safeArea = root.transform.Find(ParentName);
            return safeArea != null ? safeArea : root.transform;
        }
        return null;
    }

    private static GameObject BuildPrefab()
    {
        GameObject hud = new GameObject(HudName, typeof(RectTransform));
        hud.layer = LayerMask.NameToLayer("UI");
        RectTransform hudRect = hud.GetComponent<RectTransform>();
        hudRect.anchorMin = new Vector2(1f, 0f);
        hudRect.anchorMax = new Vector2(1f, 0f);
        hudRect.pivot = new Vector2(1f, 0f);
        hudRect.anchoredPosition = new Vector2(-230f, 250f);
        hudRect.sizeDelta = Vector2.zero;
        hud.AddComponent<SelectedMarchEffectsHud>();

        Directory.CreateDirectory(Path.GetDirectoryName(PrefabPath)!);
        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(hud, PrefabPath);
        Object.DestroyImmediate(hud);
        Debug.Log($"[MarchEffectsHud] Built prefab {PrefabPath}");
        return prefab;
    }
}
