using System.IO;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

public static class SkillCastHudInstaller
{
    private const string PrefabPath = "Assets/Prefabs/UI/Commander/Marching/SkillCastHud.prefab";
    private const string ScenePath = "Assets/Scenes/Core.unity";
    private const string RoundedSpritePath = "Assets/UI/Basic/squareRounded.png";
    private const string HudName = "SkillCastHud";
    private const string ParentName = "SafeArea";

    private static readonly Color PanelColor = new Color(0.106f, 0.125f, 0.161f, 0.92f);
    private static readonly Color FillColor = new Color(0.776f, 0.565f, 0.247f, 0.45f);
    private static readonly Color GlowColor = new Color(0.776f, 0.565f, 0.247f, 1f);
    private static readonly Color TextColor = new Color(0.925f, 0.894f, 0.824f, 1f);

    [MenuItem("Tools/5KYears/Install Skill Cast HUD")]
    public static void Install()
    {
        GameObject prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath) ?? BuildPrefab();

        Scene scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
        Transform parent = FindParent(scene);
        if (parent == null)
        {
            throw new InvalidDataException($"[SkillCastHud] {ParentName} not found under UICanvas in {ScenePath}");
        }

        Transform existing = parent.Find(HudName);
        if (existing == null)
        {
            GameObject instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab, parent);
            instance.name = HudName;
            instance.transform.SetAsLastSibling();
            EditorSceneManager.MarkSceneDirty(scene);
            EditorSceneManager.SaveScene(scene);
            Debug.Log($"[SkillCastHud] Installed under {parent.name} in {ScenePath}");
        }
        else
        {
            Debug.Log($"[SkillCastHud] Already installed under {parent.name}");
        }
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
        Sprite rounded = AssetDatabase.LoadAssetAtPath<Sprite>(RoundedSpritePath);
        TMP_FontAsset font = TMP_Settings.defaultFontAsset;

        GameObject hud = new GameObject(HudName, typeof(RectTransform));
        hud.layer = LayerMask.NameToLayer("UI");
        RectTransform hudRect = hud.GetComponent<RectTransform>();
        hudRect.anchorMin = new Vector2(1f, 0f);
        hudRect.anchorMax = new Vector2(1f, 0f);
        hudRect.pivot = new Vector2(1f, 0f);
        hudRect.anchoredPosition = new Vector2(-40f, 250f);
        hudRect.sizeDelta = new Vector2(170f, 210f);

        GameObject panel = Child(hud, "Panel");
        Stretch(panel.GetComponent<RectTransform>(), 0f, 40f, 0f, 0f);

        GameObject glow = Child(panel, "ReadyGlow");
        Stretch(glow.GetComponent<RectTransform>(), -8f, -8f, -8f, -8f);
        Image glowImage = glow.AddComponent<Image>();
        glowImage.sprite = rounded;
        glowImage.color = GlowColor;
        glowImage.raycastTarget = false;

        GameObject buttonObject = Child(panel, "Button");
        Stretch(buttonObject.GetComponent<RectTransform>(), 0f, 0f, 0f, 0f);
        Image buttonImage = buttonObject.AddComponent<Image>();
        buttonImage.sprite = rounded;
        buttonImage.color = PanelColor;
        Button button = buttonObject.AddComponent<Button>();
        button.targetGraphic = buttonImage;

        GameObject fill = Child(buttonObject, "ChargeFill");
        Stretch(fill.GetComponent<RectTransform>(), 6f, 6f, 6f, 6f);
        Image fillImage = fill.AddComponent<Image>();
        fillImage.sprite = rounded;
        fillImage.color = FillColor;
        fillImage.type = Image.Type.Filled;
        fillImage.fillMethod = Image.FillMethod.Vertical;
        fillImage.fillOrigin = (int)Image.OriginVertical.Bottom;
        fillImage.fillAmount = 0f;
        fillImage.raycastTarget = false;

        GameObject icon = Child(buttonObject, "SkillIcon");
        RectTransform iconRect = icon.GetComponent<RectTransform>();
        iconRect.anchorMin = new Vector2(0.5f, 0.5f);
        iconRect.anchorMax = new Vector2(0.5f, 0.5f);
        iconRect.sizeDelta = new Vector2(120f, 120f);
        Image iconImage = icon.AddComponent<Image>();
        iconImage.preserveAspect = true;
        iconImage.raycastTarget = false;

        GameObject status = Child(hud, "StatusText");
        RectTransform statusRect = status.GetComponent<RectTransform>();
        statusRect.anchorMin = new Vector2(0f, 0f);
        statusRect.anchorMax = new Vector2(1f, 0f);
        statusRect.pivot = new Vector2(0.5f, 0f);
        statusRect.anchoredPosition = Vector2.zero;
        statusRect.sizeDelta = new Vector2(0f, 36f);
        TextMeshProUGUI statusLabel = status.AddComponent<TextMeshProUGUI>();
        statusLabel.font = font;
        statusLabel.fontSize = 22f;
        statusLabel.color = TextColor;
        statusLabel.alignment = TextAlignmentOptions.Center;
        statusLabel.textWrappingMode = TextWrappingModes.NoWrap;
        statusLabel.overflowMode = TextOverflowModes.Ellipsis;
        statusLabel.raycastTarget = false;

        SkillCastButton castButton = hud.AddComponent<SkillCastButton>();
        SerializedObject castSerialized = new SerializedObject(castButton);
        castSerialized.FindProperty("root").objectReferenceValue = panel;
        castSerialized.FindProperty("button").objectReferenceValue = button;
        castSerialized.FindProperty("skillIcon").objectReferenceValue = iconImage;
        castSerialized.FindProperty("chargeFill").objectReferenceValue = fillImage;
        castSerialized.FindProperty("readyGlow").objectReferenceValue = glow;
        castSerialized.FindProperty("statusText").objectReferenceValue = statusLabel;
        castSerialized.ApplyModifiedPropertiesWithoutUndo();

        SelectedMarchSkillHud hudBinder = hud.AddComponent<SelectedMarchSkillHud>();
        SerializedObject binderSerialized = new SerializedObject(hudBinder);
        binderSerialized.FindProperty("castButton").objectReferenceValue = castButton;
        binderSerialized.ApplyModifiedPropertiesWithoutUndo();

        panel.SetActive(false);
        glow.SetActive(false);

        Directory.CreateDirectory(Path.GetDirectoryName(PrefabPath)!);
        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(hud, PrefabPath);
        Object.DestroyImmediate(hud);
        Debug.Log($"[SkillCastHud] Built prefab {PrefabPath}");
        return prefab;
    }

    private static GameObject Child(GameObject parent, string name)
    {
        GameObject child = new GameObject(name, typeof(RectTransform));
        child.layer = parent.layer;
        child.transform.SetParent(parent.transform, false);
        return child;
    }

    private static void Stretch(RectTransform rect, float left, float bottom, float right, float top)
    {
        rect.anchorMin = Vector2.zero;
        rect.anchorMax = Vector2.one;
        rect.offsetMin = new Vector2(left, bottom);
        rect.offsetMax = new Vector2(-right, -top);
    }
}
