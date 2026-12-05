using System.Globalization;
using System.Text;
using UnityEngine;

public static class EffectFormat
{
    public static readonly Color BuffColor = new Color(0.93f, 0.76f, 0.32f, 1f);
    public static readonly Color DebuffColor = new Color(0.9f, 0.3f, 0.25f, 1f);
    public static readonly Color ControlColor = new Color(0.66f, 0.42f, 0.9f, 1f);
    public static readonly Color DotColor = new Color(0.45f, 0.8f, 0.3f, 1f);

    public static Color KindColor(string kind)
    {
        switch (kind)
        {
            case CombatantEffect.Debuff: return DebuffColor;
            case CombatantEffect.Control: return ControlColor;
            case CombatantEffect.Dot: return DotColor;
            default: return BuffColor;
        }
    }

    public static string StatLabel(string stat)
    {
        if (string.IsNullOrEmpty(stat)) return "";
        StringBuilder label = new StringBuilder(stat.Length + 4);
        label.Append(char.ToUpperInvariant(stat[0]));
        for (int index = 1; index < stat.Length; index++)
        {
            char letter = stat[index];
            if (char.IsUpper(letter)) label.Append(' ');
            label.Append(letter);
        }
        return label.ToString();
    }

    public static string LineText(CombatantEffectLine line)
    {
        if (line == null) return "";
        string sign = line.amount > 0f ? "+" : line.amount < 0f ? "-" : "";
        float magnitude = Mathf.Abs(line.amount);
        string number = line.flat
            ? magnitude.ToString("N0", CultureInfo.InvariantCulture)
            : magnitude.ToString(magnitude % 1f == 0f ? "0" : "0.#", CultureInfo.InvariantCulture) + "%";
        return $"{sign}{number} {StatLabel(line.stat)}";
    }

    public static string TimeText(float seconds)
    {
        if (seconds < 10f) return seconds.ToString("0.0", CultureInfo.InvariantCulture) + "s";
        int whole = Mathf.CeilToInt(seconds);
        if (whole < 60) return whole + "s";
        return $"{whole / 60}m {whole % 60:00}s";
    }

    public static string Abbreviation(string name)
    {
        if (string.IsNullOrEmpty(name)) return "?";
        string[] words = name.Split(new[] { ' ' }, System.StringSplitOptions.RemoveEmptyEntries);
        if (words.Length >= 2) return $"{char.ToUpperInvariant(words[0][0])}{char.ToUpperInvariant(words[1][0])}";
        return name.Length >= 2 ? name.Substring(0, 2) : name;
    }
}
