using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

public static class NodePanelInstaller
{
    private const string UxmlPath = "Assets/UI/World/NodeInfoPanel.uxml";
    private const string OldPanelPrefabPath = "Assets/Prefabs/UI/Nodes/NodePanel.prefab";

    [MenuItem("Tools/5KYears/Install Node Panel UI")]
    public static void Install()
    {
        PanelSettings panelSettings = KingdomNameplateInstaller.EnsurePanelSettings();
        VisualTreeAsset tree = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>(UxmlPath);
        if (tree == null) throw new InvalidDataException($"Missing {UxmlPath}");

        bool wired = false;
        foreach (NodeManager manager in Object.FindObjectsByType<NodeManager>(FindObjectsInactive.Include, FindObjectsSortMode.None))
        {
            Scene scene = manager.gameObject.scene;
            if (!scene.IsValid() || !scene.isLoaded) continue;
            UiBuild.Set(manager, "worldPanelSettings", panelSettings);
            UiBuild.Set(manager, "nodePanelTree", tree);
            PrefabUtility.RecordPrefabInstancePropertyModifications(manager);
            EditorSceneManager.MarkSceneDirty(scene);
            EditorSceneManager.SaveScene(scene);
            Debug.Log($"[NodePanel] Wired world-space node panel into NodeManager in {scene.name}");
            wired = true;
            break;
        }
        if (!wired) Debug.LogWarning("[NodePanel] No NodeManager in any loaded scene; open WorldMap and run this again");

        if (AssetDatabase.LoadAssetAtPath<Object>(OldPanelPrefabPath) != null) AssetDatabase.DeleteAsset(OldPanelPrefabPath);
        AssetDatabase.SaveAssets();
    }
}
