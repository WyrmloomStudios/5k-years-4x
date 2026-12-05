using UnityEditor;
using UnityEngine;

public static class UiCornerRefresher
{
    private static readonly string[] PrefabPaths =
    {
        "Assets/Prefabs/UI/Alliance/AlliancePanel.prefab",
        "Assets/Prefabs/UI/Alliance/AllianceListRow.prefab",
        "Assets/Prefabs/UI/Alliance/AllianceInviteRow.prefab",
        "Assets/Prefabs/UI/Alliance/AllianceRequestRow.prefab",
        "Assets/Prefabs/UI/Alliance/AllianceMemberRow.prefab",
    };

    [MenuItem("Tools/5KYears/Refresh Generated UI Corners")]
    public static void Refresh()
    {
        foreach (string path in PrefabPaths)
        {
            if (AssetDatabase.LoadAssetAtPath<GameObject>(path) == null) continue;
            GameObject root = PrefabUtility.LoadPrefabContents(path);
            try
            {
                int touched = UiBuild.ApplyCornerRadius(root);
                if (touched > 0) PrefabUtility.SaveAsPrefabAsset(root, path);
                Debug.Log($"[UiCorners] {path}: {touched} image(s) updated");
            }
            finally
            {
                PrefabUtility.UnloadPrefabContents(root);
            }
        }
    }
}
