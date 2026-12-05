using TMPro;
using UnityEditor;
using UnityEngine;

public static class MarchInfoLineInstaller
{
    private const string PrefabPath = "Assets/Prefabs/UI/Commander/Marching/MarchDetailUI.prefab";

    [MenuItem("Tools/5KYears/Install March Info Line")]
    public static void Install()
    {
        GameObject root = PrefabUtility.LoadPrefabContents(PrefabPath);
        try
        {
            MarchDetailUI detailUi = root.GetComponentInChildren<MarchDetailUI>(true);
            if (detailUi == null)
            {
                Debug.LogError($"[MarchInfoLine] No MarchDetailUI in {PrefabPath}");
                return;
            }
            if (detailUi.commanderHealthBar == null)
            {
                Debug.LogError("[MarchInfoLine] MarchDetailUI has no health bar wired; the line is placed under it.");
                return;
            }

            SerializedObject serialized = new SerializedObject(detailUi);
            SerializedProperty slot = serialized.FindProperty("infoText");
            if (slot.objectReferenceValue != null)
            {
                Debug.Log($"[MarchInfoLine] Already installed: {slot.objectReferenceValue.name}");
                return;
            }

            TextMeshProUGUI line = detailUi.BuildInfoLineIfMissing();
            line.text = "12,450";
            line.gameObject.SetActive(false);
            slot.objectReferenceValue = line;
            serialized.ApplyModifiedPropertiesWithoutUndo();

            PrefabUtility.SaveAsPrefabAsset(root, PrefabPath);
            Debug.Log($"[MarchInfoLine] Added {line.name} under {line.transform.parent.name} in {PrefabPath}");
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }
    }
}
