using System;

[Serializable]
public class CombatantEffectsMessage
{
    public CombatantEffectsEntry[] entries;
    public long serverNow;
    public bool complete;
}

[Serializable]
public class CombatantEffectsEntry
{
    public string combatantId;
    public CombatantEffect[] effects;
}

[Serializable]
public class CombatantEffect
{
    public const string Buff = "buff";
    public const string Debuff = "debuff";
    public const string Control = "control";
    public const string Dot = "dot";

    public string key;
    public string kind;
    public string name;
    public string iconKey;
    public int stacks;
    public long expiresAt;
    public CombatantEffectLine[] lines;
    public string detail;

    public bool IsHarmful => kind == Debuff || kind == Control || kind == Dot;
    public bool HasTimer => expiresAt > 0;

    public float SecondsLeft(long nowEpochMs) => HasTimer ? Math.Max(0f, (expiresAt - nowEpochMs) / 1000f) : 0f;
}

[Serializable]
public class CombatantEffectLine
{
    public string stat;
    public float amount;
    public bool flat;
}
