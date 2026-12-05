using System.IO;
using UnityEditor;
using UnityEngine;

public static class CorpseSettingsInstaller
{
    private const string PrefabPath = "Assets/3rd Party/Toon_RTS/WesternKingdoms/prefabs/WK_Light_Infantry_A.prefab";
    private const string ClipPath = "Assets/3rd Party/Toon_RTS/WesternKingdoms/animation/Infantry/WK_infantry_10_death_B.FBX";
    private const string AssetPath = "Assets/Resources/" + CorpseSettings.ResourceName + ".asset";

    [MenuItem("Tools/5KYears/Install Corpse Settings")]
    public static void Install()
    {
        GameObject prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath);
        if (prefab == null)
        {
            Debug.LogError($"[CorpseSettings] Prefab not found at {PrefabPath}");
            return;
        }
        AnimationClip clip = null;
        foreach (Object asset in AssetDatabase.LoadAllAssetsAtPath(ClipPath))
        {
            if (asset is AnimationClip candidate && !candidate.name.StartsWith("__preview__"))
            {
                clip = candidate;
                break;
            }
        }
        if (clip == null)
        {
            Debug.LogError($"[CorpseSettings] No animation clip found in {ClipPath}");
            return;
        }

        Directory.CreateDirectory(Path.GetDirectoryName(AssetPath));
        CorpseSettings settings = AssetDatabase.LoadAssetAtPath<CorpseSettings>(AssetPath);
        if (settings == null)
        {
            settings = ScriptableObject.CreateInstance<CorpseSettings>();
            AssetDatabase.CreateAsset(settings, AssetPath);
        }
        settings.corpsePrefab = prefab;
        settings.deathClip = clip;
        EditorUtility.SetDirty(settings);
        AssetDatabase.SaveAssets();
        Debug.Log($"[CorpseSettings] {AssetPath} now uses {prefab.name} posed at the end of {clip.name}");
        Selection.activeObject = settings;
    }
}
