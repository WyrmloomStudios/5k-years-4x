using System;
using UnityEngine;

[Serializable]
public class AllianceBuildingData
{
    public string id;
    public string allianceId;
    public string allianceTag;
    public string allianceName;
    public string type;
    public string status;
    public int mapX;
    public int mapY;
    public float radius;
    public float territoryRadius;
    public float workRequired;
    public float workDone;
    public string workAccruedAt;
    public float ratePerSecond;
    public int garrisonTroops;
    public int garrisonMarches;
    public string completesAt;
    public string startedAt;
    public string completedAt;
    public int version;

    public bool IsBuilt => status == "built";

    public bool IsOwnAlliance
    {
        get
        {
            if (string.IsNullOrEmpty(allianceId)) return false;
            string ownId = AuthManager.Instance?.AllianceId;
            if (string.IsNullOrEmpty(ownId)) ownId = AllianceManager.Instance?.CurrentAlliance?.Id;
            return allianceId == ownId;
        }
    }

    public float ProjectedWorkDone(DateTime nowUtc)
    {
        if (IsBuilt) return workRequired;
        if (!DateTime.TryParse(workAccruedAt, null, System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out DateTime accruedAt))
            return workDone;
        double elapsedSeconds = Math.Max(0d, (nowUtc - accruedAt).TotalSeconds);
        return Mathf.Min(workRequired, workDone + (float)(ratePerSecond * elapsedSeconds));
    }

    public float Progress01(DateTime nowUtc)
        => workRequired <= 0f ? 1f : Mathf.Clamp01(ProjectedWorkDone(nowUtc) / workRequired);

    public double SecondsRemaining(DateTime nowUtc)
    {
        if (IsBuilt) return 0d;
        float remaining = workRequired - ProjectedWorkDone(nowUtc);
        if (remaining <= 0f) return 0d;
        return remaining / Mathf.Max(0.0001f, ratePerSecond);
    }

    public static string FormatDuration(double seconds)
    {
        if (seconds <= 0d) return "0s";
        TimeSpan span = TimeSpan.FromSeconds(seconds);
        if (span.TotalHours >= 1d) return $"{(int)span.TotalHours}h {span.Minutes:00}m";
        if (span.TotalMinutes >= 1d) return $"{span.Minutes}m {span.Seconds:00}s";
        return $"{span.Seconds}s";
    }
}

[Serializable]
public class AllianceBuildingRules
{
    public FlagRules flag;
}

[Serializable]
public class FlagRules
{
    public float buildSeconds;
    public float ratePerTroop;
    public float territoryRadius;
    public float minSpacing;
    public float kingdomClearance;
}

[Serializable]
public class AllianceBuildingGarrisonEntry
{
    public string marchId;
    public string kingdomId;
    public string kingdomName;
    public string playerName;
    public int troops;
}

[Serializable]
public class AllianceBuildingsResponse
{
    public AllianceBuildingData[] buildings;
}

[Serializable]
public class AllianceBuildingResponse
{
    public AllianceBuildingData building;
}

[Serializable]
public class AllianceBuildingDetailResponse
{
    public AllianceBuildingData building;
    public AllianceBuildingGarrisonEntry[] garrison;
}

[Serializable]
public class AllianceBuildingPlacedMessage
{
    public AllianceBuildingData building;
}

[Serializable]
public class AllianceBuildingChangedMessage
{
    public AllianceBuildingData building;
}

[Serializable]
public class AllianceBuildingRemovedMessage
{
    public string buildingId;
}
