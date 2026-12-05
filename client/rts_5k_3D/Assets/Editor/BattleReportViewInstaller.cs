using System.IO;
using TMPro;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

public static class BattleReportViewInstaller
{
    private const string PrefabPath = "Assets/Prefabs/UI/Mail/BattleReportView.prefab";
    private const string MailPanelPath = "Assets/Prefabs/UI/Mail/MailPanel.prefab";
    private const string ViewName = "BattleReportView";
    private const int UiLayer = 5;
    private const int CommanderRowCount = 2;

    private static readonly Color FriendlyTint = new Color(0.16f, 0.24f, 0.2f, 1f);
    private static readonly Color HostileTint = new Color(0.27f, 0.15f, 0.15f, 1f);

    [MenuItem("Tools/5KYears/Install Battle Report View")]
    public static void Install()
    {
        GameObject prefab = BuildPrefab();
        InstallIntoMailPanel(prefab);
        AssetDatabase.SaveAssets();
        Debug.Log($"[BattleReportView] Built {PrefabPath} and installed it into {MailPanelPath}");
    }

    private static GameObject BuildPrefab()
    {
        GameObject root = new GameObject(ViewName, typeof(RectTransform));
        root.layer = UiLayer;
        try
        {
            UiBuild.Stretch(root);
            root.AddComponent<LayoutElement>().ignoreLayout = true;
            BattleReportView view = root.AddComponent<BattleReportView>();

            GameObject summary = UiBuild.Node(root, "Summary");
            UiBuild.Stretch(summary);
            GameObject content = BuildScroll(summary);

            BuildHeader(content, view);

            GameObject columns = UiBuild.Node(content, "Columns");
            HorizontalLayoutGroup columnsRow = UiBuild.Row(columns, 16f);
            columnsRow.childAlignment = TextAnchor.UpperCenter;
            columnsRow.childForceExpandWidth = true;
            columnsRow.childForceExpandHeight = true;
            BattleReportArmyColumn ownColumn = BuildColumn(columns, "OwnColumn", FriendlyTint);
            BattleReportArmyColumn otherColumn = BuildColumn(columns, "OtherColumn", HostileTint);
            UiBuild.Set(view, "ownColumn", ownColumn);
            UiBuild.Set(view, "otherColumn", otherColumn);

            BuildRewards(content, view);
            BuildActions(content, view);
            BuildBackBar(root, view);
            UiBuild.Set(view, "summaryRoot", summary);

            GameObject saved = PrefabUtility.SaveAsPrefabAsset(root, PrefabPath);
            if (saved == null) throw new IOException($"Could not save {PrefabPath}");
            return saved;
        }
        finally
        {
            Object.DestroyImmediate(root);
        }
    }

    private static GameObject BuildScroll(GameObject summary)
    {
        ScrollRect scroll = summary.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 30f;

        GameObject viewport = UiBuild.Node(summary, "Viewport");
        UiBuild.Stretch(viewport);
        viewport.AddComponent<RectMask2D>();
        Image raycastSurface = viewport.AddComponent<Image>();
        raycastSurface.color = new Color(0f, 0f, 0f, 0f);

        GameObject content = UiBuild.Node(viewport, "Content");
        RectTransform contentRect = content.GetComponent<RectTransform>();
        contentRect.anchorMin = new Vector2(0f, 1f);
        contentRect.anchorMax = new Vector2(1f, 1f);
        contentRect.pivot = new Vector2(0.5f, 1f);
        contentRect.offsetMin = Vector2.zero;
        contentRect.offsetMax = Vector2.zero;
        UiBuild.Column(content, 14f, 16);
        UiBuild.FitHeight(content);

        scroll.viewport = viewport.GetComponent<RectTransform>();
        scroll.content = contentRect;
        return content;
    }

    private static void BuildHeader(GameObject summary, BattleReportView view)
    {
        GameObject header = UiBuild.Node(summary, "Header");
        UiBuild.Row(header, 16f);
        UiBuild.Size(header, -1f, 44f, 1f);

        TextMeshProUGUI result = UiBuild.Text(header, "Result", "Victory", 32f, UiBuild.Parchment);
        result.fontStyle = FontStyles.Bold;
        UiBuild.Size(result.gameObject, -1f, -1f, 1f);

        TextMeshProUGUI time = UiBuild.Text(header, "Time", "UTC 01/01 00:00", 24f, UiBuild.Muted, TextAlignmentOptions.MidlineRight);
        UiBuild.Size(time.gameObject, 240f);

        TextMeshProUGUI location = UiBuild.Text(header, "Location", "X:0 Y:0", 24f, UiBuild.Muted, TextAlignmentOptions.MidlineRight);
        location.fontStyle = FontStyles.Underline;
        UiBuild.Size(location.gameObject, 200f);

        UiBuild.Set(view, "resultText", result);
        UiBuild.Set(view, "timeText", time);
        UiBuild.Set(view, "locationText", location);
    }

    private static BattleReportArmyColumn BuildColumn(GameObject parent, string name, Color tint)
    {
        GameObject column = UiBuild.Node(parent, name);
        Image background = UiBuild.Background(column, tint);
        VerticalLayoutGroup layout = UiBuild.Column(column, 6f, 16);
        layout.childForceExpandWidth = true;
        UiBuild.Size(column, -1f, -1f, 1f);
        BattleReportArmyColumn component = column.AddComponent<BattleReportArmyColumn>();

        GameObject identity = UiBuild.Node(column, "Identity");
        UiBuild.Row(identity, 12f);
        UiBuild.Size(identity, -1f, 104f, 1f);

        GameObject avatar = UiBuild.Node(identity, "Avatar");
        Image avatarImage = avatar.AddComponent<Image>();
        avatarImage.preserveAspect = true;
        avatarImage.raycastTarget = false;
        UiBuild.Size(avatar, 96f, 96f);

        GameObject identityTexts = UiBuild.Node(identity, "Texts");
        VerticalLayoutGroup textsLayout = UiBuild.Column(identityTexts, 2f, 0);
        textsLayout.childAlignment = TextAnchor.MiddleLeft;
        UiBuild.Size(identityTexts, -1f, -1f, 1f);
        TextMeshProUGUI nameText = UiBuild.Text(identityTexts, "Name", "Name", 30f, UiBuild.Parchment);
        nameText.fontStyle = FontStyles.Bold;
        TextMeshProUGUI coordinateText = UiBuild.Text(identityTexts, "Coordinates", "X:0 Y:0", 22f, UiBuild.Muted);
        coordinateText.fontStyle = FontStyles.Underline;
        TextMeshProUGUI powerText = UiBuild.Text(identityTexts, "Power", "Power 0", 24f, UiBuild.Parchment);
        powerText.richText = true;

        GameObject[] commanderRows = new GameObject[CommanderRowCount];
        Image[] commanderIcons = new Image[CommanderRowCount];
        TextMeshProUGUI[] commanderTexts = new TextMeshProUGUI[CommanderRowCount];
        for (int rowIndex = 0; rowIndex < CommanderRowCount; rowIndex++)
        {
            GameObject row = UiBuild.Node(column, $"Commander{rowIndex + 1}");
            UiBuild.Row(row, 10f);
            UiBuild.Size(row, -1f, 60f, 1f);
            GameObject icon = UiBuild.Node(row, "Icon");
            Image iconImage = icon.AddComponent<Image>();
            iconImage.preserveAspect = true;
            iconImage.raycastTarget = false;
            UiBuild.Size(icon, 56f, 56f);
            TextMeshProUGUI label = UiBuild.Text(row, "Label", "Lvl. 1 Commander", 26f, UiBuild.Parchment);
            UiBuild.Size(label.gameObject, -1f, -1f, 1f);
            commanderRows[rowIndex] = row;
            commanderIcons[rowIndex] = iconImage;
            commanderTexts[rowIndex] = label;
        }

        GameObject divider = UiBuild.Node(column, "Divider");
        divider.AddComponent<Image>().color = UiBuild.Edge;
        UiBuild.Size(divider, -1f, 2f, 1f);

        TextMeshProUGUI troops = BuildStatRow(column, "Troops", out Button detailButton);
        TextMeshProUGUI heal = BuildStatRow(column, "Heal", out _);
        TextMeshProUGUI dead = BuildStatRow(column, "Dead", out _);
        TextMeshProUGUI wounded = BuildStatRow(column, "Wounded", out _);
        TextMeshProUGUI remaining = BuildStatRow(column, "Remaining", out _);

        UiBuild.Set(component, "background", background);
        UiBuild.Set(component, "avatarImage", avatarImage);
        UiBuild.Set(component, "nameText", nameText);
        UiBuild.Set(component, "coordinateText", coordinateText);
        UiBuild.Set(component, "powerText", powerText);
        UiBuild.SetArray(component, "commanderRows", commanderRows);
        UiBuild.SetArray(component, "commanderIcons", commanderIcons);
        UiBuild.SetArray(component, "commanderTexts", commanderTexts);
        UiBuild.Set(component, "troopsValue", troops);
        UiBuild.Set(component, "healValue", heal);
        UiBuild.Set(component, "deadValue", dead);
        UiBuild.Set(component, "woundedValue", wounded);
        UiBuild.Set(component, "remainingValue", remaining);
        UiBuild.Set(component, "troopDetailButton", detailButton);
        return component;
    }

    private static TextMeshProUGUI BuildStatRow(GameObject column, string label, out Button detailButton)
    {
        GameObject row = UiBuild.Node(column, $"{label}Row");
        UiBuild.Row(row, 8f);
        UiBuild.Size(row, -1f, 44f, 1f);

        TextMeshProUGUI name = UiBuild.Text(row, "Label", label, 26f, UiBuild.Parchment);
        UiBuild.Size(name.gameObject, -1f, -1f, 1f);
        TextMeshProUGUI value = UiBuild.Text(row, "Value", "0", 28f, UiBuild.Parchment, TextAlignmentOptions.MidlineRight);
        value.fontStyle = FontStyles.Bold;
        UiBuild.Size(value.gameObject, 180f);

        if (label == "Troops")
        {
            detailButton = UiBuild.Button(row, "DetailButton", "...", UiBuild.Bronze, UiBuild.OnBronze, 56f, 38f);
        }
        else
        {
            detailButton = null;
            UiBuild.Size(UiBuild.Node(row, "Spacer"), 56f, 38f);
        }
        return value;
    }

    private static void BuildRewards(GameObject content, BattleReportView view)
    {
        GameObject rewards = UiBuild.Node(content, "Rewards");
        UiBuild.Column(rewards, 10f, 4);

        TextMeshProUGUI title = UiBuild.Text(rewards, "Title", "Rewards", 28f, new Color(0.91f, 0.77f, 0.42f, 1f));
        title.fontStyle = FontStyles.Bold;
        UiBuild.Size(title.gameObject, -1f, 40f, 1f);

        TextMeshProUGUI xp = UiBuild.Text(rewards, "Experience", "", 24f, UiBuild.Parchment, TextAlignmentOptions.TopLeft);
        xp.textWrappingMode = TextWrappingModes.Normal;
        xp.overflowMode = TextOverflowModes.Overflow;
        xp.richText = true;

        GameObject row = UiBuild.Node(rewards, "Items");
        HorizontalLayoutGroup rowLayout = UiBuild.Row(row, 12f);
        rowLayout.childForceExpandHeight = false;
        rowLayout.childControlWidth = false;
        rowLayout.childControlHeight = false;
        UiBuild.Size(row, -1f, 100f, 1f);

        GameObject chip = UiBuild.Node(row, "ItemTemplate");
        Image chipBackground = UiBuild.Background(chip, UiBuild.Inset);
        Button chipButton = chip.AddComponent<Button>();
        chipButton.targetGraphic = chipBackground;
        chip.GetComponent<RectTransform>().sizeDelta = new Vector2(96f, 96f);
        GameObject icon = UiBuild.Node(chip, "Icon");
        Image iconImage = icon.AddComponent<Image>();
        iconImage.preserveAspect = true;
        iconImage.raycastTarget = false;
        UiBuild.Stretch(icon, 10f, 18f, 10f, 6f);
        TextMeshProUGUI count = UiBuild.Text(chip, "Count", "x1", 22f, UiBuild.Parchment, TextAlignmentOptions.BottomRight);
        count.fontStyle = FontStyles.Bold;
        count.outlineWidth = 0.2f;
        count.outlineColor = new Color32(0, 0, 0, 220);
        UiBuild.Stretch(count.gameObject, 4f, 2f, 6f, 60f);
        chip.SetActive(false);

        TextMeshProUGUI details = UiBuild.Text(rewards, "Details", "", 24f, UiBuild.Parchment, TextAlignmentOptions.TopLeft);
        details.textWrappingMode = TextWrappingModes.Normal;
        details.overflowMode = TextOverflowModes.Overflow;
        details.richText = true;

        UiBuild.Set(view, "rewardsRoot", rewards);
        UiBuild.Set(view, "rewardXpText", xp);
        UiBuild.Set(view, "rewardItemsRow", row.transform);
        UiBuild.Set(view, "rewardItemTemplate", chip);
        UiBuild.Set(view, "rewardDetailsText", details);
    }

    private static void BuildActions(GameObject summary, BattleReportView view)
    {
        GameObject actions = UiBuild.Node(summary, "Actions");
        HorizontalLayoutGroup layout = UiBuild.Row(actions, 16f);
        layout.childAlignment = TextAnchor.MiddleCenter;
        UiBuild.Size(actions, -1f, 64f, 1f);

        GameObject buttons = UiBuild.Node(actions, "Buttons");
        HorizontalLayoutGroup buttonsLayout = UiBuild.Row(buttons, 16f);
        buttonsLayout.childAlignment = TextAnchor.MiddleCenter;
        UiBuild.Size(buttons, -1f, -1f, 1f);
        Button battleLog = UiBuild.Button(buttons, "BattleLogButton", "Battle Log", UiBuild.Bronze, UiBuild.OnBronze, 240f, 60f);
        Button troopBuffs = UiBuild.Button(buttons, "TroopBuffsButton", "Troop Buffs", UiBuild.Bronze, UiBuild.OnBronze, 240f, 60f);

        GameObject pager = UiBuild.Node(actions, "Pager");
        HorizontalLayoutGroup pagerLayout = UiBuild.Row(pager, 8f);
        pagerLayout.childAlignment = TextAnchor.MiddleCenter;
        UiBuild.Size(pager, -1f, -1f, 1f);
        Button previous = UiBuild.Button(pager, "Previous", "<", UiBuild.Raised, UiBuild.Parchment, 60f, 52f);
        TextMeshProUGUI page = UiBuild.Text(pager, "Page", "Enemy 1/1", 24f, UiBuild.Parchment, TextAlignmentOptions.Center);
        UiBuild.Size(page.gameObject, 160f);
        Button next = UiBuild.Button(pager, "Next", ">", UiBuild.Raised, UiBuild.Parchment, 60f, 52f);

        UiBuild.Set(view, "battleLogButton", battleLog);
        UiBuild.Set(view, "troopBuffsButton", troopBuffs);
        UiBuild.Set(view, "pagerRoot", pager);
        UiBuild.Set(view, "previousButton", previous);
        UiBuild.Set(view, "nextButton", next);
        UiBuild.Set(view, "pageText", page);
    }

    private static void BuildBackBar(GameObject root, BattleReportView view)
    {
        GameObject backBar = UiBuild.Node(root, "BackBar");
        RectTransform rect = backBar.GetComponent<RectTransform>();
        rect.anchorMin = new Vector2(1f, 1f);
        rect.anchorMax = new Vector2(1f, 1f);
        rect.pivot = new Vector2(1f, 1f);
        rect.anchoredPosition = new Vector2(-12f, -8f);
        rect.sizeDelta = new Vector2(140f, 48f);

        Button back = UiBuild.Button(backBar, "BackButton", "Back", UiBuild.Bronze, UiBuild.OnBronze, 140f, 48f);
        UiBuild.Stretch(back.gameObject);
        backBar.SetActive(false);

        UiBuild.Set(view, "backBar", backBar);
        UiBuild.Set(view, "backButton", back);
    }

    private static void InstallIntoMailPanel(GameObject prefab)
    {
        GameObject panel = PrefabUtility.LoadPrefabContents(MailPanelPath);
        try
        {
            MailDetail detail = panel.GetComponentInChildren<MailDetail>(true);
            if (detail == null) throw new InvalidDataException($"{MailPanelPath} has no MailDetail");

            SerializedObject serializedDetail = new SerializedObject(detail);
            ScrollRect bodyScroll = serializedDetail.FindProperty("bodyScrollRect").objectReferenceValue as ScrollRect;
            if (bodyScroll == null) throw new InvalidDataException("MailDetail.bodyScrollRect is not assigned");
            Transform host = bodyScroll.transform.parent;

            Transform existing = host.Find(ViewName);
            if (existing != null) Object.DestroyImmediate(existing.gameObject);

            GameObject instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab, host);
            instance.name = ViewName;
            UiBuild.Stretch(instance);
            instance.transform.SetAsLastSibling();
            instance.SetActive(false);

            UiBuild.Set(detail, "battleReportView", instance.GetComponent<BattleReportView>());
            PrefabUtility.SaveAsPrefabAsset(panel, MailPanelPath);
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(panel);
        }
    }
}
