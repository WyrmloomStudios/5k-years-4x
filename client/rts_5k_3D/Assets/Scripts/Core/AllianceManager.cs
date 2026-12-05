using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

public class AllianceManager
{
    private static AllianceManager instance;
    public static AllianceManager Instance => instance ??= new AllianceManager();
    private AllianceManager() { }

    private static readonly string[] RankOrder =
    {
        "leader", "marshal", "diplomat", "warlord", "chancellor", "r4", "r3", "r2", "r1",
    };

    private readonly List<AllianceMemberDto> members = new List<AllianceMemberDto>();

    public AllianceDto CurrentAlliance { get; private set; }
    public bool IsInAlliance => CurrentAlliance != null;
    public IReadOnlyList<AllianceMemberDto> Members => members;

    public event Action<AllianceDto> AllianceChanged;
    public event Action<IReadOnlyList<AllianceMemberDto>> MembersChanged;

    public AllianceMemberDto MyMember
    {
        get
        {
            string playerId = AuthManager.Instance?.PlayerId;
            int index = playerId != null ? IndexOfMember(playerId) : -1;
            return index >= 0 ? members[index] : null;
        }
    }

    public string MyRank => MyMember?.Rank ?? (IsInAlliance ? "r1" : null);

    public async Task<List<AllianceDto>> ListAlliances(string query)
    {
        string suffix = string.IsNullOrWhiteSpace(query)
            ? ""
            : $"?query={Uri.EscapeDataString(query.Trim())}";
        AllianceListResponse response = await ApiClient.Instance.Get<AllianceListResponse>($"/alliances{suffix}");
        return response?.Alliances ?? new List<AllianceDto>();
    }

    public async Task<AllianceDto> JoinAlliance(string allianceId)
    {
        AllianceResponse response = await ApiClient.Instance.Post<AllianceResponse>(
            $"/alliances/{allianceId}/members", new { });
        SetCurrentAlliance(response?.Alliance);
        return CurrentAlliance;
    }

    public Task ApplyToAlliance(string allianceId, string message)
        => ApiClient.Instance.Post($"/alliances/{allianceId}/applications",
            new AllianceApplyRequest { Message = message ?? "" });

    public Task InviteByUsername(string username)
        => ApiClient.Instance.Post("/alliances/invites", new AllianceInviteRequest { Username = username });

    public async Task<List<AllianceInviteDto>> FetchInvites()
    {
        AllianceInvitesResponse response = await ApiClient.Instance.Get<AllianceInvitesResponse>("/alliances/invites");
        return response?.Invites ?? new List<AllianceInviteDto>();
    }

    public async Task<List<AllianceRequestDto>> FetchApplications()
    {
        AllianceRequestsResponse response =
            await ApiClient.Instance.Get<AllianceRequestsResponse>("/alliances/requests?kind=application");
        return response?.Requests ?? new List<AllianceRequestDto>();
    }

    public async Task<AllianceDto> RespondToRequest(string requestId, bool accept)
    {
        AllianceResponse response = await ApiClient.Instance.Post<AllianceResponse>(
            $"/alliances/requests/{requestId}/respond", new AllianceRespondRequest { Accept = accept });
        if (accept && response?.Alliance != null && !IsInAlliance) SetCurrentAlliance(response.Alliance);
        return response?.Alliance;
    }

    public async Task LeaveAlliance()
    {
        await ApiClient.Instance.Delete("/alliances/members/me");
        SetCurrentAlliance(null);
    }

    public Task KickMember(string playerId)
        => ApiClient.Instance.Delete($"/alliances/members/{playerId}");

    public async Task<AllianceMemberDto> SetMemberRank(string playerId, string rank)
    {
        AllianceMemberResponse response = await ApiClient.Instance.Patch<AllianceMemberResponse>(
            $"/alliances/members/{playerId}/rank", new AllianceRankRequest { Rank = rank });
        if (response?.Member != null && IsInAlliance) UpsertMember(CurrentAlliance.Id, response.Member);
        return response?.Member;
    }

    public async Task DisbandAlliance()
    {
        await ApiClient.Instance.Delete("/alliances/mine");
        SetCurrentAlliance(null);
    }

    public async Task<AllianceBuildingData[]> FetchBuildings()
    {
        AllianceBuildingsResponse response = await ApiClient.Instance.Get<AllianceBuildingsResponse>("/alliance-buildings/mine");
        return response?.buildings ?? new AllianceBuildingData[0];
    }

    public Task DemolishBuilding(string buildingId)
        => ApiClient.Instance.Delete($"/alliance-buildings/{buildingId}");

    public async Task<AllianceDto> FetchMine()
    {
        AllianceResponse response = await ApiClient.Instance.Get<AllianceResponse>("/alliances/mine");
        SetCurrentAlliance(response?.Alliance);
        return CurrentAlliance;
    }

    public async Task<IReadOnlyList<AllianceMemberDto>> FetchMembers()
    {
        if (!IsInAlliance)
        {
            SetMembers(null);
            return Members;
        }

        AllianceMembersResponse response = await ApiClient.Instance.Get<AllianceMembersResponse>(
            $"/alliances/{CurrentAlliance.Id}/members");
        SetMembers(response?.Members);
        return Members;
    }

    public void HandleMemberJoined(string allianceId, AllianceMemberDto member)
        => UpsertMember(allianceId, member);

    public void HandleMemberRankChanged(string allianceId, AllianceMemberDto member)
        => UpsertMember(allianceId, member);

    public void HandleMemberRemoved(string allianceId, string playerId, string reason)
    {
        if (!IsForCurrentAlliance(allianceId)) return;

        if (!string.IsNullOrEmpty(playerId) && playerId == AuthManager.Instance?.PlayerId)
        {
            SetCurrentAlliance(null);
            return;
        }

        int index = IndexOfMember(playerId);
        if (index < 0) return;

        members.RemoveAt(index);
        MembersChanged?.Invoke(Members);
    }

    private void UpsertMember(string allianceId, AllianceMemberDto member)
    {
        if (member == null || !IsForCurrentAlliance(allianceId)) return;

        int index = IndexOfMember(member.PlayerId);
        if (index >= 0) members[index] = member;
        else members.Add(member);

        SortMembers();
        MembersChanged?.Invoke(Members);
    }

    private bool IsForCurrentAlliance(string allianceId)
        => IsInAlliance && CurrentAlliance.Id == allianceId;

    private int IndexOfMember(string playerId)
    {
        for (int index = 0; index < members.Count; index++)
        {
            if (members[index].PlayerId == playerId) return index;
        }

        return -1;
    }

    private void SortMembers()
    {
        members.Sort((first, second) =>
        {
            int byRank = RankOrderOf(first.Rank).CompareTo(RankOrderOf(second.Rank));
            return byRank != 0
                ? byRank
                : string.Compare(first.Username, second.Username, StringComparison.Ordinal);
        });
    }

    private static int RankOrderOf(string rank)
    {
        int index = Array.IndexOf(RankOrder, rank);
        return index < 0 ? RankOrder.Length : index;
    }

    public AllianceMemberDto FindMemberByRank(string rank)
    {
        foreach (AllianceMemberDto member in members)
        {
            if (member.Rank == rank) return member;
        }

        return null;
    }

    public async Task<AllianceDto> CreateAlliance(AllianceCreateRequest request)
    {
        AllianceResponse response = await ApiClient.Instance.Post<AllianceResponse>("/alliances", request);
        SetCurrentAlliance(response?.Alliance);
        return CurrentAlliance;
    }

    public void HandleAllianceChanged(string allianceId)
    {
        if (string.IsNullOrEmpty(allianceId))
        {
            SetCurrentAlliance(null);
            return;
        }

        if (CurrentAlliance != null && CurrentAlliance.Id == allianceId) return;

        RefreshQuietly();
    }

    private async void RefreshQuietly()
    {
        try
        {
            await FetchMine();
        }
        catch (Exception e)
        {
            Debug.LogError($"[AllianceManager] Refresh failed: {e.Message}");
        }
    }

    private void SetCurrentAlliance(AllianceDto alliance)
    {
        bool allianceChanged = CurrentAlliance?.Id != alliance?.Id;
        CurrentAlliance = alliance;

        if (allianceChanged) SetMembers(null);

        AllianceChanged?.Invoke(alliance);
    }

    private void SetMembers(List<AllianceMemberDto> fetched)
    {
        members.Clear();
        if (fetched != null) members.AddRange(fetched);

        MembersChanged?.Invoke(Members);
    }
}
