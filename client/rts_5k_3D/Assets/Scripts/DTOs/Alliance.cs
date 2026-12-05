using System;
using System.Collections.Generic;
using Newtonsoft.Json;

public class AllianceDto
{
    [JsonProperty("id")] public string Id { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("tag")] public string Tag { get; set; }
    [JsonProperty("description")] public string Description { get; set; }
    [JsonProperty("language")] public string Language { get; set; }
    [JsonProperty("joinType")] public string JoinType { get; set; }
    [JsonProperty("leaderPlayerId")] public string LeaderPlayerId { get; set; }
    [JsonProperty("memberCount")] public int MemberCount { get; set; }
    [JsonProperty("createdAt")] public DateTime CreatedAt { get; set; }
}

public class AllianceResponse
{
    [JsonProperty("alliance")] public AllianceDto Alliance { get; set; }
}

public class AllianceMemberDto
{
    [JsonProperty("playerId")] public string PlayerId { get; set; }
    [JsonProperty("username")] public string Username { get; set; }
    [JsonProperty("power")] public long Power { get; set; }
    [JsonProperty("rank")] public string Rank { get; set; }
    [JsonProperty("rankName")] public string RankName { get; set; }
    [JsonProperty("level")] public int Level { get; set; }
    [JsonProperty("isOffice")] public bool IsOffice { get; set; }
    [JsonProperty("joinedAt")] public DateTime JoinedAt { get; set; }
}

public class AllianceMembersResponse
{
    [JsonProperty("members")] public List<AllianceMemberDto> Members { get; set; }
}

public class AllianceCreateRequest
{
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("tag")] public string Tag { get; set; }
    [JsonProperty("description")] public string Description { get; set; }
    [JsonProperty("language")] public string Language { get; set; }
    [JsonProperty("joinType")] public string JoinType { get; set; }
}

public class AllianceListResponse
{
    [JsonProperty("alliances")] public List<AllianceDto> Alliances { get; set; }
}

public class AllianceRequestDto
{
    [JsonProperty("id")] public string Id { get; set; }
    [JsonProperty("allianceId")] public string AllianceId { get; set; }
    [JsonProperty("playerId")] public string PlayerId { get; set; }
    [JsonProperty("username")] public string Username { get; set; }
    [JsonProperty("kind")] public string Kind { get; set; }
    [JsonProperty("message")] public string Message { get; set; }
    [JsonProperty("createdAt")] public DateTime CreatedAt { get; set; }
}

public class AllianceRequestsResponse
{
    [JsonProperty("requests")] public List<AllianceRequestDto> Requests { get; set; }
}

public class AllianceInviteDto
{
    [JsonProperty("requestId")] public string RequestId { get; set; }
    [JsonProperty("createdAt")] public DateTime CreatedAt { get; set; }
    [JsonProperty("alliance")] public AllianceDto Alliance { get; set; }
}

public class AllianceInvitesResponse
{
    [JsonProperty("invites")] public List<AllianceInviteDto> Invites { get; set; }
}

public class AllianceMemberResponse
{
    [JsonProperty("member")] public AllianceMemberDto Member { get; set; }
}

public class AllianceApplyRequest
{
    [JsonProperty("message")] public string Message { get; set; }
}

public class AllianceInviteRequest
{
    [JsonProperty("username")] public string Username { get; set; }
}

public class AllianceRespondRequest
{
    [JsonProperty("accept")] public bool Accept { get; set; }
}

public class AllianceRankRequest
{
    [JsonProperty("rank")] public string Rank { get; set; }
}
