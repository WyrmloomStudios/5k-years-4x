using System;
using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class ActiveAlliancePage : MonoBehaviour
{
    [Header("References")]
    [SerializeField] public GameObject membersContent;
    [SerializeField] public GameObject leaderFrame;
    [SerializeField] public GameObject marshalFrame;
    [SerializeField] public GameObject diplomatFrame;
    [SerializeField] public GameObject warlordFrame;
    [SerializeField] public GameObject chancellorFrame;

    [Header("Management")]
    [SerializeField] private AllianceMemberRow memberRowPrefab;
    [SerializeField] private TMP_InputField inviteInput;
    [SerializeField] private Button inviteButton;
    [SerializeField] private GameObject inviteGroup;
    [SerializeField] private Transform requestsContent;
    [SerializeField] private AllianceRequestRow requestRowPrefab;
    [SerializeField] private GameObject requestsGroup;
    [SerializeField] private Button leaveButton;
    [SerializeField] private Button disbandButton;
    [SerializeField] private Button placeFlagButton;
    [SerializeField] private TextMeshProUGUI statusText;

    [Header("Buildings")]
    [SerializeField] private GameObject buildingsGroup;
    [SerializeField] private Transform buildingsContent;
    [SerializeField] private AllianceBuildingRow buildingRowPrefab;
    [SerializeField] private TextMeshProUGUI buildingsEmptyText;

    private readonly List<GameObject> buildingRows = new List<GameObject>();

    private static readonly (string Rank, string Label)[] Offices =
    {
        ("leader", "Leader"),
        ("marshal", "Marshal"),
        ("diplomat", "Diplomat"),
        ("warlord", "Warlord"),
        ("chancellor", "Chancellor"),
    };

    private readonly Dictionary<string, AllianceOfficeFrame> framesByRank =
        new Dictionary<string, AllianceOfficeFrame>();
    private readonly List<GameObject> memberRows = new List<GameObject>();
    private readonly List<GameObject> requestRows = new List<GameObject>();
    private AlliancePage panel;
    private bool busy;

    private void Awake()
    {
        panel = GetComponentInParent<AlliancePage>(true);
        GameObject[] frameObjects =
        {
            leaderFrame, marshalFrame, diplomatFrame, warlordFrame, chancellorFrame,
        };

        for (int index = 0; index < Offices.Length; index++)
        {
            GameObject frameObject = frameObjects[index];
            if (frameObject == null) continue;

            AllianceOfficeFrame frame = frameObject.GetComponent<AllianceOfficeFrame>();
            if (frame == null)
            {
                Debug.LogError(
                    $"[ActiveAlliancePage] {frameObject.name} has no AllianceOfficeFrame component.");
                continue;
            }

            framesByRank[Offices[index].Rank] = frame;
        }

        if (inviteButton != null) inviteButton.onClick.AddListener(OnInviteClicked);
        if (inviteInput != null) inviteInput.onSubmit.AddListener(_ => OnInviteClicked());
        if (leaveButton != null) leaveButton.onClick.AddListener(OnLeaveClicked);
        if (disbandButton != null) disbandButton.onClick.AddListener(OnDisbandClicked);
        if (placeFlagButton != null) placeFlagButton.onClick.AddListener(OnPlaceFlagClicked);
    }

    private void OnEnable()
    {
        AllianceManager.Instance.MembersChanged += OnMembersChanged;
        AllianceManager.Instance.AllianceChanged += OnAllianceChanged;

        SetStatus(null);
        BindOffices();
        BindMembers();
        RefreshMembers();
        RefreshBuildings();
    }

    private void OnDisable()
    {
        AllianceManager.Instance.MembersChanged -= OnMembersChanged;
        AllianceManager.Instance.AllianceChanged -= OnAllianceChanged;
        ClearRows(memberRows);
        ClearRows(requestRows);
        ClearRows(buildingRows);
    }

    private void OnMembersChanged(IReadOnlyList<AllianceMemberDto> members)
    {
        BindOffices();
        BindMembers();
    }

    private void OnAllianceChanged(AllianceDto alliance)
    {
        if (alliance != null) RefreshMembers();
    }

    private async void RefreshMembers()
    {
        try
        {
            await AllianceManager.Instance.FetchMembers();
            await RefreshRequests();
        }
        catch (Exception exception)
        {
            Debug.LogError($"[ActiveAlliancePage] Member refresh failed: {exception.Message}");
        }
    }

    private void BindOffices()
    {
        foreach ((string rank, string label) in Offices)
        {
            if (!framesByRank.TryGetValue(rank, out AllianceOfficeFrame frame)) continue;

            frame.Bind(AllianceManager.Instance.FindMemberByRank(rank), label);
        }
    }

    private void BindMembers()
    {
        ClearRows(memberRows);
        string viewerRank = AllianceManager.Instance.MyRank ?? "r1";
        string viewerId = AuthManager.Instance?.PlayerId;
        AllianceRanks.Definition viewer = AllianceRanks.Get(viewerRank);

        if (inviteGroup != null) inviteGroup.SetActive(viewer.CanInvite);
        if (requestsGroup != null) requestsGroup.SetActive(viewer.CanInvite);
        if (leaveButton != null) leaveButton.gameObject.SetActive(viewerRank != "leader");
        if (disbandButton != null) disbandButton.gameObject.SetActive(viewerRank == "leader");
        if (placeFlagButton != null) placeFlagButton.gameObject.SetActive(viewer.CanBuild);

        if (membersContent == null || memberRowPrefab == null) return;
        foreach (AllianceMemberDto member in AllianceManager.Instance.Members)
        {
            AllianceMemberRow row = Instantiate(memberRowPrefab, membersContent.transform);
            row.Bind(member, viewerRank, member.PlayerId == viewerId, OnSetRank, OnKick);
            memberRows.Add(row.gameObject);
        }
    }

    private async System.Threading.Tasks.Task RefreshRequests()
    {
        ClearRows(requestRows);
        if (!AllianceRanks.Get(AllianceManager.Instance.MyRank).CanInvite) return;
        if (requestsContent == null || requestRowPrefab == null) return;

        List<AllianceRequestDto> requests = await AllianceManager.Instance.FetchApplications();
        if (this == null || !isActiveAndEnabled) return;
        ClearRows(requestRows);
        foreach (AllianceRequestDto request in requests)
        {
            AllianceRequestRow row = Instantiate(requestRowPrefab, requestsContent);
            row.Bind(request, OnRespond);
            requestRows.Add(row.gameObject);
        }
    }

    private async void OnSetRank(AllianceMemberDto member, string rank)
    {
        if (busy || member == null || string.IsNullOrEmpty(rank)) return;
        await Run(async () =>
        {
            await AllianceManager.Instance.SetMemberRank(member.PlayerId, rank);
            await AllianceManager.Instance.FetchMembers();
        });
    }

    private async void OnKick(AllianceMemberDto member)
    {
        if (busy || member == null) return;
        await Run(async () =>
        {
            await AllianceManager.Instance.KickMember(member.PlayerId);
            await AllianceManager.Instance.FetchMembers();
            SetStatus($"{member.Username} was removed.");
        });
    }

    private async void OnRespond(AllianceRequestDto request, bool accept)
    {
        if (busy || request == null) return;
        await Run(async () =>
        {
            await AllianceManager.Instance.RespondToRequest(request.Id, accept);
            await AllianceManager.Instance.FetchMembers();
            await RefreshRequests();
            SetStatus(accept ? $"{request.Username} joined." : $"{request.Username} declined.");
        });
    }

    private async void OnInviteClicked()
    {
        string username = inviteInput != null ? inviteInput.text.Trim() : "";
        if (busy || username.Length == 0) return;
        await Run(async () =>
        {
            await AllianceManager.Instance.InviteByUsername(username);
            if (inviteInput != null) inviteInput.text = "";
            SetStatus($"Invite sent to {username}.");
        });
    }

    private async void OnLeaveClicked()
    {
        if (busy) return;
        await Run(async () =>
        {
            await AllianceManager.Instance.LeaveAlliance();
            panel?.ShowBranchPage();
        });
    }

    private async void RefreshBuildings()
    {
        if (buildingsContent == null || buildingRowPrefab == null) return;
        try
        {
            AllianceBuildingData[] buildings = await AllianceManager.Instance.FetchBuildings();
            if (this == null || !isActiveAndEnabled) return;
            ClearRows(buildingRows);
            bool canDemolish = AllianceRanks.Get(AllianceManager.Instance.MyRank).CanBuild;
            foreach (AllianceBuildingData building in buildings)
            {
                AllianceBuildingRow row = Instantiate(buildingRowPrefab, buildingsContent);
                row.Bind(building, canDemolish, OnLocateBuilding, OnDemolishBuilding);
                buildingRows.Add(row.gameObject);
            }
            if (buildingsEmptyText != null) buildingsEmptyText.gameObject.SetActive(buildings.Length == 0);
        }
        catch (Exception exception)
        {
            Debug.LogError($"[ActiveAlliancePage] Buildings refresh failed: {exception.Message}");
        }
    }

    private void OnLocateBuilding(AllianceBuildingData building)
    {
        if (building == null) return;
        if (WorldMapManager.Instance == null || MapCameraController.Instance == null)
        {
            SetStatus("Open the world map to jump to a building.");
            return;
        }
        MenuManager.Instance.CloseAll();
        MapCameraController.Instance.MoveCameraTo(WorldMapManager.Instance.CoordToWorldPos(building.mapX, building.mapY));
    }

    private async void OnDemolishBuilding(AllianceBuildingData building)
    {
        if (busy || building == null) return;
        await Run(async () =>
        {
            await AllianceManager.Instance.DemolishBuilding(building.id);
            SetStatus($"{AllianceBuildingPanel.TitleFor(building)} at X: {building.mapX} Y: {building.mapY} demolished.");
        });
        RefreshBuildings();
    }

    private void OnPlaceFlagClicked()
    {
        if (busy) return;
        if (AllianceBuildingManager.Instance == null)
        {
            SetStatus("Open the world map to place a flag.");
            return;
        }
        MenuManager.Instance.CloseAll();
        AllianceBuildingManager.Instance.BeginPlacement();
    }

    private async void OnDisbandClicked()
    {
        if (busy) return;
        await Run(async () =>
        {
            await AllianceManager.Instance.DisbandAlliance();
            panel?.ShowBranchPage();
        });
    }

    private async System.Threading.Tasks.Task Run(Func<System.Threading.Tasks.Task> action)
    {
        busy = true;
        SetStatus(null);
        try
        {
            await action();
        }
        catch (ApiException exception)
        {
            SetStatus(Describe(exception));
        }
        catch (Exception exception)
        {
            Debug.LogError($"[ActiveAlliancePage] {exception.Message}");
            SetStatus("Could not reach the server. Try again.");
        }
        finally
        {
            busy = false;
        }
    }

    private static void ClearRows(List<GameObject> rows)
    {
        foreach (GameObject row in rows)
        {
            if (row != null) Destroy(row);
        }
        rows.Clear();
    }

    private void SetStatus(string message)
    {
        if (statusText == null) return;
        statusText.text = message ?? "";
        statusText.gameObject.SetActive(!string.IsNullOrEmpty(message));
    }

    private static string Describe(ApiException error)
    {
        switch (error.ErrorCode)
        {
            case "INSUFFICIENT_RANK": return "Your rank can't do that.";
            case "NOT_LEADER": return "Only the leader can do that.";
            case "LEADER_MUST_TRANSFER": return "Hand over leadership before leaving.";
            case "PLAYER_NOT_FOUND": return "No player by that name.";
            case "TARGET_ALREADY_IN_ALLIANCE": return "That player is already in an alliance.";
            case "REQUEST_PENDING": return "That player already has a pending request.";
            case "REQUEST_NOT_FOUND": return "That request was already answered.";
            case "OFFICE_TAKEN": return "That office was just filled.";
            case "TARGET_NOT_IN_ALLIANCE": return "That player is no longer a member.";
            case "NOT_YOUR_BUILDING": return "That building belongs to another alliance.";
            case "NOT_FOUND": return "That building is already gone.";
            default: return "That didn't work. Try again.";
        }
    }
}
