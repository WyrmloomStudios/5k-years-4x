using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using UnityEngine;

public static class GameTerms
{
    public static readonly Color PhysicalColor = new Color(0.85f, 0.25f, 0.22f);
    public static readonly Color MagicalColor  = new Color(0.35f, 0.65f, 0.95f);
    public static readonly Color TrueColor     = new Color(0.95f, 0.85f, 0.35f);
    public static readonly Color PoisonColor   = new Color(0.45f, 0.78f, 0.30f);
    public static readonly Color BleedColor    = new Color(0.72f, 0.20f, 0.32f);
    public static readonly Color ControlColor  = new Color(0.65f, 0.50f, 0.95f);
    public static readonly Color CritColor     = new Color(0.95f, 0.60f, 0.25f);
    public static readonly Color DefensiveColor = new Color(0.40f, 0.78f, 0.60f);

    private static readonly Dictionary<string, Color> TermColors =
        new(StringComparer.OrdinalIgnoreCase) {
            { "physical damage", PhysicalColor },
            { "magical damage",  MagicalColor },
            { "magic damage",    MagicalColor },
            { "true damage",     TrueColor },
            { "cleave",          CritColor },
            { "evade",           DefensiveColor },
            { "evades",          DefensiveColor },
            { "block",           DefensiveColor },
            { "blocks",          DefensiveColor },
        };

    private static readonly Regex TermPattern = BuildTermPattern();

    private static readonly Dictionary<Color, string> HexCache = new();

    public static string Highlight(string text)
    {
        if (string.IsNullOrEmpty(text)) return text;

        return TermPattern.Replace(text, match =>
        {
            if (!match.Groups[1].Success) return match.Value;

            Color color = TermColors[match.Groups[1].Value];
            return $"<color=#{Hex(color)}><u>{match.Value}</u></color>";
        });
    }

    private static Regex BuildTermPattern()
    {
        List<string> terms = new(TermColors.Keys);
        terms.Sort((left, right) => right.Length.CompareTo(left.Length));

        List<string> escaped = new();
        foreach (string term in terms)
            escaped.Add(Regex.Escape(term));

        return new Regex(
            $@"<color=[^>]*>.*?</color>|<[^>]+>|\b({string.Join("|", escaped)})\b",
            RegexOptions.IgnoreCase);
    }

    private static string Hex(Color color)
    {
        if (HexCache.TryGetValue(color, out string cached)) return cached;

        string hex = ColorUtility.ToHtmlStringRGB(color);
        HexCache[color] = hex;
        return hex;
    }

    private const string MagicalDamageDescription =
        "Spell damage. Scales with Intelligence.";
    private const string EvadeDescription =
        "A chance to dodge an incoming attack outright, taking none of its damage.";
    private const string BlockDescription =
        "A chance to absorb an incoming attack, halving the damage it deals.";

    private static readonly Dictionary<string, string> StatDescriptions =
        new(StringComparer.OrdinalIgnoreCase) {
            { "strength",     "Raises the Physical Damage of this commander's attacks and skills." },
            { "dexterity",    "Raises Critical Strike Chance, the odds an attack lands as a critical hit." },
            { "intelligence", "Raises the Magical Damage of this commander's spell-based skills." },
            { "agility",      "Raises attack speed so the army strikes more often. Each point gives less than the one before it." },
            { "siege",        "Raises damage dealt to fortifications and the garrisons defending them." },
            { "leadership",   "Sets how many troops this commander can lead on a single march." },

            { "physical damage", "Weapon damage. Scales with Strength and is reduced by the defending army's Defense." },
            { "magical damage",  MagicalDamageDescription },
            { "magic damage",    MagicalDamageDescription },
            { "true damage",     "Damage that ignores defenses and always lands in full." },

            { "critical strike chance", "The chance an attack lands as a critical strike." },
            { "critical strike damage", "The multiplier a critical strike applies to its damage. 1.5x lands for 150%." },
            { "hit chance",             "The chance an attack connects. A missed attack deals nothing." },

            { "cleave", "Strikes spill onto additional engaged enemies for a portion of the primary hit." },
            { "evade",  EvadeDescription },
            { "evades", EvadeDescription },
            { "block",  BlockDescription },
            { "blocks", BlockDescription },
        };

    public static string GetStatDescription(string statName)
    {
        if (string.IsNullOrEmpty(statName)) return null;

        return StatDescriptions.TryGetValue(statName, out string description)
            ? description
            : null;
    }
}
