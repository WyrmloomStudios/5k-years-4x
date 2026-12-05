using UnityEngine;

public enum DamageType { Normal, Physical, Magical, True, Heal }

[System.Serializable]
public class Damage {
    public DamageType damageType;
    public int amount;
    public int hp;
    public bool isCrit;
    public bool isSkill;
    public string dot;
    public string outcome;

    public Damage(DamageType type, int amt, bool crit = false) {
        this.damageType = type;
        this.amount = amt;
        this.isCrit = crit;
    }

    public static DamageType Parse(string type) {
        return type switch {
            "physical" => DamageType.Physical,
            "magical"  => DamageType.Magical,
            "true"     => DamageType.True,
            _          => DamageType.Normal
        };
    }

    public static Color GetColor(DamageType type) {
        return type switch {
            DamageType.Normal   => Color.white,
            DamageType.Physical => new Color(1f, 0.82f, 0.2f),
            DamageType.Magical  => new Color(0.45f, 0.75f, 1f),
            DamageType.True     => new Color(1f, 0.5f, 0f),
            DamageType.Heal     => new Color(89f / 255f, 230f / 255f, 102f / 255f),
            _                   => Color.white
        };
    }

    public static Color GetDotColor(string dot) {
        return dot switch {
            "bleed"  => new Color(0.9f, 0.15f, 0.15f),
            "poison" => new Color(0.45f, 0.9f, 0.3f),
            "burn"   => new Color(1f, 0.55f, 0.1f),
            _        => new Color(0.9f, 0.15f, 0.15f)
        };
    }

    public static readonly Color OutcomeColor = new Color(0.8f, 0.8f, 0.8f);
    public static readonly Color SkillColor = new Color(1f, 1f, 0f);

    public static string OutcomeText(string outcome) {
        return outcome switch {
            "dodge"  => "Dodge",
            "block"  => "Block",
            "absorb" => "Absorb",
            _        => null
        };
    }

    public Color PopupColor() {
        if (!string.IsNullOrEmpty(outcome)) return OutcomeColor;
        if (!string.IsNullOrEmpty(dot)) return GetDotColor(dot);
        if (isSkill) return SkillColor;
        return GetColor(damageType);
    }

    public string PopupText() {
        if (damageType == DamageType.Heal) return "+" + FormatNumber(amount);
        string word = OutcomeText(outcome);
        if (word != null) return word;
        return FormatNumber(amount);
    }

    public bool ShowsPopup => damageType == DamageType.Heal
        ? amount > 0
        : amount > 0 || OutcomeText(outcome) != null;

    private static string FormatNumber(int value) {
        return value.ToString("N0", System.Globalization.CultureInfo.InvariantCulture);
    }
}