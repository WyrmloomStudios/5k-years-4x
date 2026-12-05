using System.IO;
using TMPro;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

public static class AlliancePanelInstaller
{
    private const string PanelPath = "Assets/Prefabs/UI/Alliance/AlliancePanel.prefab";
    private const string RowFolder = "Assets/Prefabs/UI/Alliance";

    [MenuItem("Tools/5KYears/Install Alliance Panel UI")]
    public static void Install()
    {
        AllianceListRow listRow = BuildListRow();
        AllianceInviteRow inviteRow = BuildInviteRow();
        AllianceRequestRow requestRow = BuildRequestRow();
        AllianceMemberRow memberRow = BuildMemberRow();

        GameObject root = PrefabUtility.LoadPrefabContents(PanelPath);
        try
        {
            InstallJoinPage(root, listRow, inviteRow);
            InstallManagement(root, memberRow, requestRow);
            InstallPlaceFlagButton(root);
            InstallBuildingsGroup(root, BuildBuildingRow());
            PrefabUtility.SaveAsPrefabAsset(root, PanelPath);
            Debug.Log($"[AlliancePanel] Installed join and management UI into {PanelPath}");
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }
    }

    private static void InstallJoinPage(GameObject root, AllianceListRow listRow, AllianceInviteRow inviteRow)
    {
        Transform join = root.transform.Find("JoinPage");
        if (join == null) throw new InvalidDataException("AlliancePanel has no JoinPage");
        GameObject page = join.gameObject;
        if (page.transform.Find("Header") != null)
        {
            Debug.Log("[AlliancePanel] JoinPage already installed");
            return;
        }

        UiBuild.Background(page, UiBuild.Panel, false);
        UiBuild.Column(page, 12f, 24);

        GameObject header = UiBuild.Node(page, "Header");
        UiBuild.Row(header, 10f);
        UiBuild.Size(header, -1f, 56f);
        UiBuild.Button(header, "BackButton", "Back", UiBuild.Raised, UiBuild.Parchment, 120f, 48f);
        TMP_InputField search = UiBuild.InputField(header, "SearchInput", "Search by name or tag");
        UiBuild.Button(header, "SearchButton", "Search", UiBuild.Bronze, UiBuild.OnBronze, 150f, 48f);

        TextMeshProUGUI status = UiBuild.Text(page, "StatusText", "", 22f, UiBuild.Bronze);
        UiBuild.Size(status.gameObject, -1f, 30f);
        status.gameObject.SetActive(false);

        GameObject invitesGroup = UiBuild.Node(page, "InvitesGroup");
        UiBuild.Column(invitesGroup, 6f, 0);
        UiBuild.Size(invitesGroup, -1f, 200f);
        TextMeshProUGUI invitesTitle = UiBuild.Text(invitesGroup, "Title", "Invitations", 24f, UiBuild.Parchment);
        UiBuild.Size(invitesTitle.gameObject, -1f, 32f);
        Transform invitesContent = UiBuild.ScrollList(invitesGroup, "InvitesList", 150f);
        invitesGroup.SetActive(false);

        TextMeshProUGUI listTitle = UiBuild.Text(page, "AlliancesTitle", "Alliances", 24f, UiBuild.Parchment);
        UiBuild.Size(listTitle.gameObject, -1f, 32f);
        Transform alliancesContent = UiBuild.ScrollList(page, "AlliancesList", 0f);

        AllianceJoinPage joinPage = page.GetComponent<AllianceJoinPage>() ?? page.AddComponent<AllianceJoinPage>();
        UiBuild.Set(joinPage, "searchInput", search);
        UiBuild.Set(joinPage, "searchButton", header.transform.Find("SearchButton").GetComponent<Button>());
        UiBuild.Set(joinPage, "backButton", header.transform.Find("BackButton").GetComponent<Button>());
        UiBuild.Set(joinPage, "alliancesContent", alliancesContent);
        UiBuild.Set(joinPage, "allianceRowPrefab", listRow);
        UiBuild.Set(joinPage, "invitesContent", invitesContent);
        UiBuild.Set(joinPage, "inviteRowPrefab", inviteRow);
        UiBuild.Set(joinPage, "invitesGroup", invitesGroup);
        UiBuild.Set(joinPage, "statusText", status);
    }

    private static void InstallManagement(GameObject root, AllianceMemberRow memberRow, AllianceRequestRow requestRow)
    {
        Transform active = root.transform.Find("ActiveAlliancePage");
        if (active == null) throw new InvalidDataException("AlliancePanel has no ActiveAlliancePage");
        ActiveAlliancePage page = active.GetComponent<ActiveAlliancePage>();
        if (page == null) throw new InvalidDataException("ActiveAlliancePage component missing");

        Transform membersContent = active.Find("MembersPanel/Members/Scroll View/Viewport/Content");
        if (membersContent != null)
        {
            UiBuild.Column(membersContent.gameObject, 6f, 4);
            UiBuild.FitHeight(membersContent.gameObject);
        }

        Transform settings = active.Find("SettingsPanel");
        if (settings == null) throw new InvalidDataException("ActiveAlliancePage has no SettingsPanel");
        if (settings.Find("Management") != null)
        {
            Debug.Log("[AlliancePanel] Management group already installed");
            return;
        }

        GameObject management = UiBuild.Node(settings, "Management");
        UiBuild.Stretch(management, 16f, 16f, 16f, 16f);
        UiBuild.Column(management, 10f, 12);

        GameObject inviteGroup = UiBuild.Node(management, "InviteGroup");
        UiBuild.Row(inviteGroup, 10f);
        UiBuild.Size(inviteGroup, -1f, 52f);
        TMP_InputField inviteInput = UiBuild.InputField(inviteGroup, "InviteInput", "Invite by username");
        Button inviteButton = UiBuild.Button(inviteGroup, "InviteButton", "Invite", UiBuild.Bronze, UiBuild.OnBronze, 150f, 48f);

        GameObject requestsGroup = UiBuild.Node(management, "RequestsGroup");
        UiBuild.Column(requestsGroup, 6f, 0);
        UiBuild.Size(requestsGroup, -1f, -1f, -1f, 1f);
        TextMeshProUGUI requestsTitle = UiBuild.Text(requestsGroup, "Title", "Applications", 24f, UiBuild.Parchment);
        UiBuild.Size(requestsTitle.gameObject, -1f, 32f);
        Transform requestsContent = UiBuild.ScrollList(requestsGroup, "RequestsList", 0f);

        TextMeshProUGUI status = UiBuild.Text(management, "StatusText", "", 22f, UiBuild.Bronze);
        UiBuild.Size(status.gameObject, -1f, 30f);
        status.gameObject.SetActive(false);

        GameObject actions = UiBuild.Node(management, "Actions");
        UiBuild.Row(actions, 10f);
        UiBuild.Size(actions, -1f, 52f);
        Button leave = UiBuild.Button(actions, "LeaveButton", "Leave alliance", UiBuild.Raised, UiBuild.Parchment, 220f, 48f);
        Button disband = UiBuild.Button(actions, "DisbandButton", "Disband alliance", UiBuild.Danger, UiBuild.Parchment, 240f, 48f);

        UiBuild.Set(page, "memberRowPrefab", memberRow);
        UiBuild.Set(page, "inviteInput", inviteInput);
        UiBuild.Set(page, "inviteButton", inviteButton);
        UiBuild.Set(page, "inviteGroup", inviteGroup);
        UiBuild.Set(page, "requestsContent", requestsContent);
        UiBuild.Set(page, "requestRowPrefab", requestRow);
        UiBuild.Set(page, "requestsGroup", requestsGroup);
        UiBuild.Set(page, "leaveButton", leave);
        UiBuild.Set(page, "disbandButton", disband);
        UiBuild.Set(page, "statusText", status);
    }

    private static void InstallBuildingsGroup(GameObject root, AllianceBuildingRow rowPrefab)
    {
        Transform active = root.transform.Find("ActiveAlliancePage");
        ActiveAlliancePage page = active != null ? active.GetComponent<ActiveAlliancePage>() : null;
        Transform management = active != null ? active.Find("SettingsPanel/Management") : null;
        if (page == null || management == null) throw new InvalidDataException("ActiveAlliancePage management group missing");

        Transform existing = management.Find("BuildingsGroup");
        if (existing != null) Object.DestroyImmediate(existing.gameObject);

        GameObject group = UiBuild.Node(management.gameObject, "BuildingsGroup");
        UiBuild.Column(group, 6f, 0);
        UiBuild.Size(group, -1f, -1f, -1f, 1f);
        Transform actions = management.Find("Actions");
        if (actions != null) group.transform.SetSiblingIndex(actions.GetSiblingIndex());

        TextMeshProUGUI title = UiBuild.Text(group, "Title", "Alliance buildings", 24f, UiBuild.Parchment);
        UiBuild.Size(title.gameObject, -1f, 32f);
        TextMeshProUGUI empty = UiBuild.Text(group, "EmptyText", "No flags yet. Hold on empty ground to place one.", 18f, UiBuild.Muted);
        UiBuild.Size(empty.gameObject, -1f, 26f);
        Transform content = UiBuild.ScrollList(group, "BuildingsList", 0f);

        UiBuild.Set(page, "buildingsGroup", group);
        UiBuild.Set(page, "buildingsContent", content);
        UiBuild.Set(page, "buildingRowPrefab", rowPrefab);
        UiBuild.Set(page, "buildingsEmptyText", empty);
    }

    private static AllianceBuildingRow BuildBuildingRow()
    {
        GameObject row = NewRow("AllianceBuildingRow", 56f);
        GameObject texts = UiBuild.Node(row, "Texts");
        UiBuild.Column(texts, 0f, 0);
        UiBuild.Size(texts, -1f, -1f, 1f);
        TextMeshProUGUI name = UiBuild.Text(texts, "Name", "Alliance Flag", 20f, UiBuild.Parchment);
        UiBuild.Size(name.gameObject, -1f, 26f);
        TextMeshProUGUI status = UiBuild.Text(texts, "Status", "Built", 16f, UiBuild.Muted);
        UiBuild.Size(status.gameObject, -1f, 22f);
        TextMeshProUGUI coords = UiBuild.Text(row, "Coords", "X: 0  Y: 0", 18f, UiBuild.Bronze, TextAlignmentOptions.MidlineRight);
        UiBuild.Size(coords.gameObject, 150f);
        Button locate = UiBuild.Button(row, "LocateButton", "Go to", UiBuild.Raised, UiBuild.Parchment, 100f, 42f);
        Button demolish = UiBuild.Button(row, "DemolishButton", "Demolish", UiBuild.Danger, UiBuild.Parchment, 120f, 42f);
        TextMeshProUGUI demolishText = demolish.GetComponentInChildren<TextMeshProUGUI>();

        AllianceBuildingRow component = row.AddComponent<AllianceBuildingRow>();
        UiBuild.Set(component, "nameText", name);
        UiBuild.Set(component, "coordsText", coords);
        UiBuild.Set(component, "statusText", status);
        UiBuild.Set(component, "locateButton", locate);
        UiBuild.Set(component, "demolishButton", demolish);
        UiBuild.Set(component, "demolishText", demolishText);
        return SavePrefab<AllianceBuildingRow>(row);
    }

    public static void InstallBuildingsOnly()
    {
        AllianceBuildingRow rowPrefab = BuildBuildingRow();
        GameObject root = PrefabUtility.LoadPrefabContents(PanelPath);
        try
        {
            InstallPlaceFlagButton(root);
            InstallBuildingsGroup(root, rowPrefab);
            PrefabUtility.SaveAsPrefabAsset(root, PanelPath);
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }
    }

    private static void InstallPlaceFlagButton(GameObject root)
    {
        Transform active = root.transform.Find("ActiveAlliancePage");
        ActiveAlliancePage page = active != null ? active.GetComponent<ActiveAlliancePage>() : null;
        Transform actions = active != null ? active.Find("SettingsPanel/Management/Actions") : null;
        if (page == null || actions == null) throw new InvalidDataException("ActiveAlliancePage management actions missing");

        Transform existing = actions.Find("PlaceFlagButton");
        Button placeFlag = existing != null
            ? existing.GetComponent<Button>()
            : UiBuild.Button(actions.gameObject, "PlaceFlagButton", "Place flag", UiBuild.Bronze, UiBuild.OnBronze, 180f, 48f);
        placeFlag.transform.SetAsFirstSibling();
        UiBuild.Set(page, "placeFlagButton", placeFlag);
    }

    private static GameObject NewRow(string name, float height)
    {
        GameObject row = new GameObject(name, typeof(RectTransform));
        row.layer = LayerMask.NameToLayer("UI");
        UiBuild.Background(row, UiBuild.Raised);
        UiBuild.Row(row, 10f, 10);
        UiBuild.Size(row, -1f, height, 1f);
        return row;
    }

    private static T SavePrefab<T>(GameObject row) where T : Component
    {
        string path = $"{RowFolder}/{row.name}.prefab";
        GameObject saved = PrefabUtility.SaveAsPrefabAsset(row, path);
        Object.DestroyImmediate(row);
        return saved.GetComponent<T>();
    }

    private static AllianceListRow BuildListRow()
    {
        GameObject row = NewRow("AllianceListRow", 64f);
        GameObject texts = UiBuild.Node(row, "Texts");
        UiBuild.Column(texts, 0f, 0);
        UiBuild.Size(texts, -1f, -1f, 1f);
        TextMeshProUGUI name = UiBuild.Text(texts, "Name", "[TAG] Alliance", 24f, UiBuild.Parchment);
        TextMeshProUGUI detail = UiBuild.Text(texts, "Detail", "0 members", 18f, UiBuild.Muted);
        Button action = UiBuild.Button(row, "ActionButton", "Join", UiBuild.Bronze, UiBuild.OnBronze, 140f, 44f);

        AllianceListRow component = row.AddComponent<AllianceListRow>();
        UiBuild.Set(component, "nameText", name);
        UiBuild.Set(component, "detailText", detail);
        UiBuild.Set(component, "actionButton", action);
        UiBuild.Set(component, "actionLabel", action.transform.Find("Label").GetComponent<TextMeshProUGUI>());
        return SavePrefab<AllianceListRow>(row);
    }

    private static AllianceInviteRow BuildInviteRow()
    {
        GameObject row = NewRow("AllianceInviteRow", 56f);
        TextMeshProUGUI name = UiBuild.Text(row, "Name", "Invited to [TAG] Alliance", 22f, UiBuild.Parchment);
        UiBuild.Size(name.gameObject, -1f, -1f, 1f);
        Button accept = UiBuild.Button(row, "AcceptButton", "Accept", UiBuild.Bronze, UiBuild.OnBronze, 130f, 42f);
        Button decline = UiBuild.Button(row, "DeclineButton", "Decline", UiBuild.Raised, UiBuild.Parchment, 130f, 42f);

        AllianceInviteRow component = row.AddComponent<AllianceInviteRow>();
        UiBuild.Set(component, "nameText", name);
        UiBuild.Set(component, "acceptButton", accept);
        UiBuild.Set(component, "declineButton", decline);
        return SavePrefab<AllianceInviteRow>(row);
    }

    private static AllianceRequestRow BuildRequestRow()
    {
        GameObject row = NewRow("AllianceRequestRow", 64f);
        GameObject texts = UiBuild.Node(row, "Texts");
        UiBuild.Column(texts, 0f, 0);
        UiBuild.Size(texts, -1f, -1f, 1f);
        TextMeshProUGUI name = UiBuild.Text(texts, "Name", "Player", 22f, UiBuild.Parchment);
        TextMeshProUGUI message = UiBuild.Text(texts, "Message", "No message", 18f, UiBuild.Muted);
        Button accept = UiBuild.Button(row, "AcceptButton", "Accept", UiBuild.Bronze, UiBuild.OnBronze, 130f, 42f);
        Button decline = UiBuild.Button(row, "DeclineButton", "Decline", UiBuild.Raised, UiBuild.Parchment, 130f, 42f);

        AllianceRequestRow component = row.AddComponent<AllianceRequestRow>();
        UiBuild.Set(component, "nameText", name);
        UiBuild.Set(component, "messageText", message);
        UiBuild.Set(component, "acceptButton", accept);
        UiBuild.Set(component, "declineButton", decline);
        return SavePrefab<AllianceRequestRow>(row);
    }

    private static AllianceMemberRow BuildMemberRow()
    {
        GameObject row = NewRow("AllianceMemberRow", 56f);
        TextMeshProUGUI name = UiBuild.Text(row, "Name", "Player", 22f, UiBuild.Parchment);
        UiBuild.Size(name.gameObject, -1f, -1f, 1f);
        TextMeshProUGUI rank = UiBuild.Text(row, "Rank", "R1", 20f, UiBuild.Bronze);
        UiBuild.Size(rank.gameObject, 130f);
        TextMeshProUGUI power = UiBuild.Text(row, "Power", "0", 20f, UiBuild.Muted, TextAlignmentOptions.MidlineRight);
        UiBuild.Size(power.gameObject, 150f);
        Button promote = UiBuild.Button(row, "PromoteButton", "▲", UiBuild.Raised, UiBuild.Parchment, 48f, 42f);
        Button demote = UiBuild.Button(row, "DemoteButton", "▼", UiBuild.Raised, UiBuild.Parchment, 48f, 42f);
        Button transfer = UiBuild.Button(row, "TransferButton", "Leader", UiBuild.Bronze, UiBuild.OnBronze, 110f, 42f);
        Button kick = UiBuild.Button(row, "KickButton", "Kick", UiBuild.Danger, UiBuild.Parchment, 90f, 42f);

        AllianceMemberRow component = row.AddComponent<AllianceMemberRow>();
        UiBuild.Set(component, "nameText", name);
        UiBuild.Set(component, "rankText", rank);
        UiBuild.Set(component, "powerText", power);
        UiBuild.Set(component, "promoteButton", promote);
        UiBuild.Set(component, "demoteButton", demote);
        UiBuild.Set(component, "kickButton", kick);
        UiBuild.Set(component, "transferButton", transfer);
        return SavePrefab<AllianceMemberRow>(row);
    }
}
