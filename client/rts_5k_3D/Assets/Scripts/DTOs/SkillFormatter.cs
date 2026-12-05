using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

public static class SkillFormatter
{
    private static readonly Regex PlaceholderPattern =
        new(@"\{\{\s*(\w+)\.(\w+)(?:\.(\w+))?\s*\}\}");

    private static readonly string[] FormulaFields = {
        "amount", "fromAmount", "chance", "tick", "duration", "healthThreshold", "targets",
    };

    private const string LockedColor = "#8E8E8E";

    public static string Format(Skill skill, int level)
        => Format(skill?.DescriptionTemplate, skill?.Effects, level);

    public static string Format(
        string template,
        List<SkillEffect> effects,
        int level)
    {
        if (string.IsNullOrEmpty(template)) return template;

        int levelCount = LevelCount(effects);

        string filled = PlaceholderPattern.Replace(template, match =>
        {
            string kind = match.Groups[1].Value;
            string field = match.Groups[2].Value;

            ValueFormula formula = ResolveFormula(effects, kind, field);
            if (formula == null)
                return match.Value;

            if (match.Groups[3].Success)
            {
                return match.Groups[3].Value switch {
                    "scalesWith" => FormatScalesWith(formula) ?? match.Value,
                    "abs"        => FormatProgression(formula, level, levelCount, true),
                    _            => match.Value
                };
            }

            return FormatProgression(formula, level, levelCount);
        });

        return GameTerms.Highlight(filled);
    }

    public static float Evaluate(
        ValueFormula formula,
        IReadOnlyDictionary<string, float> attributes,
        int level)
    {
        if (formula == null) return 0f;

        float attr = AttributeFactor(formula.Attributes, attributes);
        return EvaluateCurve(formula.Curve, attr, level);
    }

    private static float EvaluateCurve(LevelCurve curve, float attr, int level)
    {
        if (curve == null) return attr;

        int steps = System.Math.Max(0, level - 1);
        switch (curve.Type)
        {
            case "geometric":
                return (curve.Base + attr) * (float)System.Math.Pow(curve.Factor, steps);
            case "table":
                if (curve.Values == null || curve.Values.Count == 0) return attr;
                int idx = System.Math.Min(System.Math.Max(level - 1, 0), curve.Values.Count - 1);
                return curve.Values[idx] + attr;
            default:
                return (curve.Base + attr) + (curve.Step * steps);
        }
    }

    private static ValueFormula ResolveFormula(
        List<SkillEffect> effects, string kind, string field)
    {
        if (effects == null) return null;

        if (kind == "stat_buff" || kind == "stat_debuff" || kind == "stat_convert")
        {
            foreach (var effect in effects)
            {
                if (effect.Kind != kind) continue;
                if (effect.Stat == field) return effect.Amount;
                if (kind == "stat_convert" && effect.FromStat == field)
                    return effect.FromAmount;
            }
        }
        else if (kind == "dot")
        {
            foreach (var effect in effects)
                if (effect.Kind == kind && effect.Status == field)
                    return effect.Amount;
        }

        return FindEffect(effects, kind)?.Field(field);
    }

    private static string FormatScalesWith(ValueFormula formula)
    {
        if (formula.Attributes == null) return null;

        List<string> icons = new();
        foreach (AttributeScaling entry in formula.Attributes)
            if (!string.IsNullOrEmpty(entry.Attribute))
                icons.Add($"<sprite name=\"{entry.Attribute.ToLowerInvariant()}\">");

        return icons.Count == 0 ? null : string.Join(" ", icons);
    }

    private static SkillEffect FindEffect(List<SkillEffect> effects, string kind)
    {
        if (effects == null) return null;
        foreach (var effect in effects)
            if (effect.Kind == kind) return effect;
        return null;
    }

    private static float AttributeFactor(
        List<AttributeScaling> scaling,
        IReadOnlyDictionary<string, float> attributes)
    {
        if (scaling == null || scaling.Count == 0) return 0f;

        float total = 0f;
        foreach (var entry in scaling)
        {
            float attributeValue = 0f;
            if (attributes != null && entry.Attribute != null)
                attributes.TryGetValue(entry.Attribute, out attributeValue);
            total += entry.Coefficient * attributeValue;
        }

        return total;
    }

    private static float Magnitude(ValueFormula formula, int level, bool absolute)
    {
        float value = Evaluate(formula, null, level);
        return absolute ? System.Math.Abs(value) : value;
    }

    private static string FormatProgression(
        ValueFormula formula,
        int level,
        int levelCount,
        bool absolute = false)
    {
        if (levelCount <= 1)
            return Bold(Number(Magnitude(formula, level, absolute)));

        List<string> values = new(levelCount);
        bool varies = false;
        for (int lvl = 1; lvl <= levelCount; lvl++)
        {
            values.Add(Number(Magnitude(formula, lvl, absolute)));
            if (values[lvl - 1] != values[0]) varies = true;
        }

        if (!varies) return Bold(values[0]);

        int current = System.Math.Min(System.Math.Max(level, 1), levelCount);
        values[current - 1] =
            $"</color>{Bold(values[current - 1])}<color={LockedColor}>";

        return $"<color={LockedColor}>({string.Join("/", values)})</color>";
    }

    private static int LevelCount(List<SkillEffect> effects)
    {
        if (effects == null) return 1;

        int count = 1;
        foreach (SkillEffect effect in effects)
            foreach (string field in FormulaFields)
            {
                List<float> values = effect.Field(field)?.Curve?.Values;
                if (values != null && values.Count > count) count = values.Count;
            }

        return count;
    }

    private static string Number(float value)
    {
        return value.ToString("0.##", CultureInfo.InvariantCulture);
    }

    private static string Bold(string value) => $"<b>{value}</b>";
}
