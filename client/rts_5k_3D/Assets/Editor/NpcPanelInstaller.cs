using System.IO;
using TMPro;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

public static class NpcPanelInstaller
{
    private const string MarkerPrefabPath = "Assets/Prefabs/NpcMarker.prefab";
    private const string ConfirmPrefabPath = "Assets/Prefabs/UI/MarchConfirmUI.prefab";
    private const string OldPanelPrefabPath = "Assets/Prefabs/UI/EnemyPanel.prefab";
    private const string PivotName = "InfoPanelPivot";
    private const int UiLayer = 5;
    private const float CanvasScale = 0.01f;
    private static readonly Vector3 PivotLocalPosition = new Vector3(0f, 3.2f, 0f);
    private static readonly Vector2 PanelSize = new Vector2(360f, 250f);

    [MenuItem("Tools/5KYears/Install NPC Info Panel")]
    public static void Install()
    {
        GameObject confirmPrefab = AssetDatabase.LoadAssetAtPath<GameObject>(ConfirmPrefabPath);
        if (confirmPrefab == null) throw new InvalidDataException($"Missing {ConfirmPrefabPath}");

        GameObject root = PrefabUtility.LoadPrefabContents(MarkerPrefabPath);
        try
        {
            EnemyArmySelectable selectable = root.GetComponent<EnemyArmySelectable>();
            if (selectable == null) throw new InvalidDataException($"{MarkerPrefabPath} has no EnemyArmySelectable");

            Transform existing = root.transform.Find(PivotName);
            if (existing != null) Object.DestroyImmediate(existing.gameObject);

            GameObject pivot = new GameObject(PivotName);
            pivot.transform.SetParent(root.transform, false);
            pivot.transform.localPosition = PivotLocalPosition;
            pivot.AddComponent<Billboard>();

            NpcInfoPanel panel = BuildPanel(pivot, confirmPrefab);
            UiBuild.Set(selectable, "infoPanel", panel);
            UiBuild.Set(selectable, "panelPrefab", null);

            PrefabUtility.SaveAsPrefabAsset(root, MarkerPrefabPath);
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }

        if (AssetDatabase.LoadAssetAtPath<Object>(OldPanelPrefabPath) != null) AssetDatabase.DeleteAsset(OldPanelPrefabPath);
        AssetDatabase.SaveAssets();
        Debug.Log($"[NpcPanel] Installed the world-space NPC info panel into {MarkerPrefabPath}");
    }

    private static NpcInfoPanel BuildPanel(GameObject pivot, GameObject confirmPrefab)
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
        NpcInfoPanel panel = canvasObject.AddComponent<NpcInfoPanel>();

        GameObject frame = UiBuild.Node(canvasObject, "Frame");
        UiBuild.Stretch(frame);
        UiBuild.Background(frame, UiBuild.Panel);
        UiBuild.Column(frame, 8f, 14);

        GameObject header = UiBuild.Node(frame, "Header");
        UiBuild.Row(header, 12f);
        UiBuild.Size(header, -1f, 80f, 1f);

        GameObject portraitFrame = UiBuild.Node(header, "PortraitFrame");
        UiBuild.Background(portraitFrame, UiBuild.Inset);
        UiBuild.Size(portraitFrame, 76f, 76f);
        GameObject portrait = UiBuild.Node(portraitFrame, "Portrait");
        Image portraitImage = portrait.AddComponent<Image>();
        portraitImage.preserveAspect = true;
        portraitImage.raycastTarget = false;
        UiBuild.Stretch(portrait, 4f, 4f, 4f, 4f);

        GameObject identity = UiBuild.Node(header, "Identity");
        VerticalLayoutGroup identityLayout = UiBuild.Column(identity, 2f, 0);
        identityLayout.childAlignment = TextAnchor.MiddleLeft;
        UiBuild.Size(identity, -1f, -1f, 1f);
        TextMeshProUGUI name = UiBuild.Text(identity, "Name", "Barbarian Camp", 26f, UiBuild.Parchment);
        name.fontStyle = FontStyles.Bold;

        GameObject levelRow = UiBuild.Node(identity, "LevelRow");
        UiBuild.Row(levelRow, 8f);
        UiBuild.Size(levelRow, -1f, 26f, 1f);
        GameObject classification = UiBuild.Node(levelRow, "Classification");
        Image classificationImage = UiBuild.Background(classification, UiBuild.Bronze);
        classificationImage.raycastTarget = false;
        UiBuild.Size(classification, 16f, 16f);
        TextMeshProUGUI level = UiBuild.Text(levelRow, "Level", "Lv. 1", 20f, UiBuild.Bronze);
        level.fontStyle = FontStyles.Bold;
        UiBuild.Size(level.gameObject, -1f, -1f, 1f);

        TextMeshProUGUI coords = UiBuild.Text(frame, "Coords", "X: 0  Y: 0", 18f, UiBuild.Muted);
        UiBuild.Size(coords.gameObject, -1f, 24f, 1f);

        GameObject powerRow = UiBuild.Node(frame, "PowerRow");
        UiBuild.Row(powerRow, 8f);
        UiBuild.Size(powerRow, -1f, 28f, 1f);
        TextMeshProUGUI powerLabel = UiBuild.Text(powerRow, "Label", "Power", 20f, UiBuild.Muted);
        UiBuild.Size(powerLabel.gameObject, -1f, -1f, 1f);
        TextMeshProUGUI power = UiBuild.Text(powerRow, "Value", "0", 22f, UiBuild.Parchment, TextAlignmentOptions.MidlineRight);
        power.fontStyle = FontStyles.Bold;
        UiBuild.Size(power.gameObject, 160f);

        Button attack = UiBuild.Button(frame, "AttackButton", "Attack", UiBuild.Danger, UiBuild.Parchment, -1f, 52f);
        UiBuild.Size(attack.gameObject, -1f, 52f, 1f);

        UiBuild.Set(panel, "canvas", canvas);
        UiBuild.Set(panel, "portraitImage", portraitImage);
        UiBuild.Set(panel, "classificationImage", classificationImage);
        UiBuild.Set(panel, "nameText", name);
        UiBuild.Set(panel, "levelText", level);
        UiBuild.Set(panel, "coordsText", coords);
        UiBuild.Set(panel, "powerText", power);
        UiBuild.Set(panel, "attackButton", attack);
        UiBuild.Set(panel, "confirmUIPrefab", confirmPrefab);
        canvasObject.SetActive(false);
        return panel;
    }
}
