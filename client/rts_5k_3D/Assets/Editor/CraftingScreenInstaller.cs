using System.IO;
using UnityEditor;
using UnityEditor.Events;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

public static class CraftingScreenInstaller
{
    private const string PrefabPath = "Assets/Prefabs/UI/Crafting/CraftingScreen.prefab";
    private const string ButtonIconPath = "Assets/Art/Icons/UI/crafting_button.png";
    private const string ScenePath = "Assets/Scenes/Core.unity";
    private const string ScreenName = "CraftingScreen";
    private const string ButtonName = "CraftingButton";
    private const string ActionsBarName = "ActionsBar";
    private const string InventoryButtonName = "InventoryButton";

    [MenuItem("Tools/5KYears/Install Crafting Screen")]
    public static void Install()
    {
        GameObject prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath) ?? BuildPrefab();

        Scene scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
        Button inventoryButton = FindInventoryButton(scene);
        if (inventoryButton == null)
        {
            throw new InvalidDataException($"[CraftingScreen] {ActionsBarName}/{InventoryButtonName} not found in {ScenePath}");
        }

        GameObject inventoryPanel = inventoryButton.onClick.GetPersistentEventCount() > 0
            ? inventoryButton.onClick.GetPersistentTarget(0) as GameObject
            : null;
        Transform screenParent = inventoryPanel != null ? inventoryPanel.transform.parent : inventoryButton.transform.root;

        GameObject screen = FindChild(screenParent, ScreenName);
        if (screen == null)
        {
            screen = (GameObject)PrefabUtility.InstantiatePrefab(prefab, screenParent);
            screen.name = ScreenName;
            if (inventoryPanel != null) screen.transform.SetSiblingIndex(inventoryPanel.transform.GetSiblingIndex() + 1);
            else screen.transform.SetAsLastSibling();
            screen.SetActive(false);
        }

        Transform actionsBar = inventoryButton.transform.parent;
        if (FindChild(actionsBar, ButtonName) == null)
        {
            GameObject craftingButtonObject = Object.Instantiate(inventoryButton.gameObject, actionsBar);
            craftingButtonObject.name = ButtonName;
            craftingButtonObject.transform.SetSiblingIndex(inventoryButton.transform.GetSiblingIndex() + 1);

            Button craftingButton = craftingButtonObject.GetComponent<Button>();
            while (craftingButton.onClick.GetPersistentEventCount() > 0)
            {
                UnityEventTools.RemovePersistentListener(craftingButton.onClick, 0);
            }
            UnityAction<bool> setActive = screen.SetActive;
            UnityEventTools.AddBoolPersistentListener(craftingButton.onClick, setActive, true);

            Sprite icon = AssetDatabase.LoadAssetAtPath<Sprite>(ButtonIconPath);
            Image iconImage = FindIconImage(craftingButtonObject);
            if (icon != null && iconImage != null) iconImage.sprite = icon;
        }

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        Debug.Log($"[CraftingScreen] Installed {ScreenName} under {screenParent.name} and {ButtonName} in {ActionsBarName}");
    }

    private static Button FindInventoryButton(Scene scene)
    {
        foreach (GameObject root in scene.GetRootGameObjects())
        {
            foreach (Transform candidate in root.GetComponentsInChildren<Transform>(true))
            {
                if (candidate.name != InventoryButtonName) continue;
                if (candidate.parent == null || candidate.parent.name != ActionsBarName) continue;
                Button button = candidate.GetComponent<Button>();
                if (button != null) return button;
            }
        }
        return null;
    }

    private static GameObject FindChild(Transform parent, string childName)
    {
        if (parent == null) return null;
        Transform child = parent.Find(childName);
        return child != null ? child.gameObject : null;
    }

    private static Image FindIconImage(GameObject buttonObject)
    {
        Image rootImage = buttonObject.GetComponent<Image>();
        foreach (Image image in buttonObject.GetComponentsInChildren<Image>(true))
        {
            if (image != rootImage) return image;
        }
        return rootImage;
    }

    private static GameObject BuildPrefab()
    {
        GameObject screen = new GameObject(ScreenName, typeof(RectTransform));
        screen.layer = LayerMask.NameToLayer("UI");
        RectTransform screenRect = screen.GetComponent<RectTransform>();
        screenRect.anchorMin = Vector2.zero;
        screenRect.anchorMax = Vector2.one;
        screenRect.offsetMin = Vector2.zero;
        screenRect.offsetMax = Vector2.zero;
        screen.AddComponent<Image>();
        screen.AddComponent<CraftingScreen>();

        Directory.CreateDirectory(Path.GetDirectoryName(PrefabPath)!);
        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(screen, PrefabPath);
        Object.DestroyImmediate(screen);
        Debug.Log($"[CraftingScreen] Built prefab {PrefabPath}");
        return prefab;
    }
}
