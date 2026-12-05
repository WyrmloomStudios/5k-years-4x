using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.AddressableAssets;
using UnityEditor.AddressableAssets.Settings;
using UnityEngine;

public class ItemIcons : AssetPostprocessor
{
    private const string IconRoot = "Assets/Art/Icons/Items";
    private const string AddressPrefix = "items/icons/";

    private static bool IsItemIcon(string path)
    {
        return path.StartsWith(IconRoot + "/", StringComparison.Ordinal)
            && path.EndsWith(".png", StringComparison.OrdinalIgnoreCase);
    }

    private static string AddressOf(string iconPath)
    {
        string relative = iconPath.Substring(IconRoot.Length + 1);
        string withoutExtension = Path.ChangeExtension(relative, null).Replace('\\', '/');
        return AddressPrefix + withoutExtension.ToLowerInvariant();
    }

    private static void OnPostprocessAllAssets(string[] imported, string[] deleted, string[] moved, string[] movedFrom)
    {
        List<string> icons = imported.Concat(moved).Where(IsItemIcon).ToList();
        if (icons.Count == 0) return;
        EditorApplication.delayCall += () => Register(icons);
    }

    [MenuItem("Tools/5KYears/Register Item Icons")]
    public static void RegisterAll()
    {
        if (!AssetDatabase.IsValidFolder(IconRoot)) return;
        List<string> icons = AssetDatabase.FindAssets("t:Texture2D", new[] { IconRoot })
            .Select(AssetDatabase.GUIDToAssetPath)
            .Where(IsItemIcon)
            .ToList();
        Register(icons);
    }

    private static void Register(List<string> icons)
    {
        AddressableAssetSettings settings = AddressableAssetSettingsDefaultObject.Settings;
        if (settings == null)
        {
            Debug.LogWarning("[ItemIcons] No Addressables settings; item icons are not addressable.");
            return;
        }

        foreach (string iconPath in icons)
        {
            string guid = AssetDatabase.AssetPathToGUID(iconPath);
            if (string.IsNullOrEmpty(guid)) continue;
            string address = AddressOf(iconPath);
            foreach (AddressableAssetGroup group in settings.groups)
            {
                if (group == null) continue;
                foreach (AddressableAssetEntry stale in group.entries.Where(entry => entry.address == address && entry.guid != guid).ToList())
                {
                    settings.RemoveAssetEntry(stale.guid);
                }
            }
            AddressableAssetEntry entry = settings.CreateOrMoveEntry(guid, settings.DefaultGroup);
            entry.address = address;
            settings.SetDirty(AddressableAssetSettings.ModificationEvent.EntryModified, entry, true);
        }
        AssetDatabase.SaveAssets();
        Debug.Log($"[ItemIcons] Registered {icons.Count} item icons under {AddressPrefix}");
    }
}
