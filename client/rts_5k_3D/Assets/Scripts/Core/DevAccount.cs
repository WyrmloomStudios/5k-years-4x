using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using System.Text.RegularExpressions;
using UnityEngine;

public static class DevAccount
{
    private static readonly string[] CurrentPlayerTypeNames =
    {
        "Unity.Multiplayer.Playmode.CurrentPlayer",
        "Unity.Multiplayer.PlayMode.CurrentPlayer",
    };

    private static readonly Regex AccountTagPattern = new Regex(@"^account\s*(\d+)$", RegexOptions.IgnoreCase);

    public const int MinSlot = 1;
    public const int MaxSlot = 99;

    public static bool Enabled => Debug.isDebugBuild;

    public static int ResolveSlot(int fallbackSlot)
    {
        if (TryCommandLineSlot(out int slot)) return slot;
        if (TryPlayModeTagSlot(out slot)) return slot;
        return Mathf.Clamp(fallbackSlot, MinSlot, MaxSlot);
    }

    private static bool IsValidSlot(int slot) => slot >= MinSlot && slot <= MaxSlot;

    private static bool TryCommandLineSlot(out int slot)
    {
        string[] arguments = Environment.GetCommandLineArgs();
        for (int index = 0; index < arguments.Length - 1; index++)
        {
            if (!string.Equals(arguments[index], "-account", StringComparison.OrdinalIgnoreCase)) continue;
            if (int.TryParse(arguments[index + 1], out slot) && IsValidSlot(slot)) return true;
        }
        slot = 0;
        return false;
    }

    private static bool TryPlayModeTagSlot(out int slot)
    {
        foreach (string tag in PlayModeTags())
        {
            if (string.IsNullOrEmpty(tag)) continue;
            Match match = AccountTagPattern.Match(tag.Trim());
            if (match.Success && int.TryParse(match.Groups[1].Value, out slot) && IsValidSlot(slot)) return true;
        }
        slot = 0;
        return false;
    }

    private static List<string> PlayModeTags()
    {
        List<string> tags = new List<string>();
        Type currentPlayer = FindCurrentPlayerType();
        if (currentPlayer == null) return tags;

        object rawTags = null;
        try
        {
            MethodInfo readOnlyTags = currentPlayer.GetMethod("ReadOnlyTags", BindingFlags.Public | BindingFlags.Static, null, Type.EmptyTypes, null);
            if (readOnlyTags != null) rawTags = readOnlyTags.Invoke(null, null);
            if (rawTags == null)
            {
                PropertyInfo tagsProperty = currentPlayer.GetProperty("Tags", BindingFlags.Public | BindingFlags.Static);
                if (tagsProperty != null) rawTags = tagsProperty.GetValue(null);
            }
        }
        catch (Exception exception)
        {
            Debug.LogWarning($"[DevAccount] Could not read Multiplayer Play Mode tags: {exception.Message}");
        }

        if (rawTags is IEnumerable enumerable)
            foreach (object tag in enumerable)
                if (tag != null) tags.Add(tag.ToString());
        return tags;
    }

    private static Type FindCurrentPlayerType()
    {
        foreach (Assembly assembly in AppDomain.CurrentDomain.GetAssemblies())
        {
            foreach (string typeName in CurrentPlayerTypeNames)
            {
                Type type = assembly.GetType(typeName, false);
                if (type != null) return type;
            }
        }
        return null;
    }
}
