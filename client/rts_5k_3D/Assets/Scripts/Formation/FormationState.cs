using System;
using UnityEngine;

public readonly struct FormationState
{
    public const string None = "none";
    public const string Forming = "forming";
    public const string Formed = "formed";
    public const string Unforming = "unforming";

    public readonly string Key;
    public readonly string StoredPhase;
    public readonly DateTime? EndsAtUtc;
    public readonly float FacingRadians;

    public FormationState(string key, string storedPhase, DateTime? endsAtUtc, float facingRadians)
    {
        Key = string.IsNullOrEmpty(key) ? None : key;
        StoredPhase = string.IsNullOrEmpty(storedPhase) ? None : storedPhase;
        EndsAtUtc = endsAtUtc;
        FacingRadians = facingRadians;
    }

    public static readonly FormationState Empty = new FormationState(None, None, null, 0f);

    public static FormationState FromWire(string key, string phase, string endsAt, float facing)
    {
        DateTime? parsed = null;
        if (!string.IsNullOrEmpty(endsAt) && DateTime.TryParse(endsAt, null, System.Globalization.DateTimeStyles.RoundtripKind, out DateTime value))
            parsed = value.ToUniversalTime();
        return new FormationState(key, phase, parsed, facing);
    }

    public string PhaseAt(DateTime nowUtc)
    {
        if (Key == None || StoredPhase == None) return None;
        bool ended = !EndsAtUtc.HasValue || EndsAtUtc.Value <= nowUtc;
        if (StoredPhase == Forming) return ended ? Formed : Forming;
        if (StoredPhase == Unforming) return ended ? None : Unforming;
        return Formed;
    }

    public string ActiveKeyAt(DateTime nowUtc) => PhaseAt(nowUtc) == None ? None : Key;

    public float SecondsLeftAt(DateTime nowUtc)
    {
        if (!EndsAtUtc.HasValue) return 0f;
        return Mathf.Max(0f, (float)(EndsAtUtc.Value - nowUtc).TotalSeconds);
    }

    public bool SameAs(FormationState other) =>
        Key == other.Key && StoredPhase == other.StoredPhase && EndsAtUtc == other.EndsAtUtc && Mathf.Approximately(FacingRadians, other.FacingRadians);
}
