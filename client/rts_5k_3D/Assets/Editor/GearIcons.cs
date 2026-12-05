using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.AddressableAssets;
using UnityEditor.AddressableAssets.Settings;
using UnityEngine;

public class GearIcons : AssetPostprocessor
{
    private const string IconFolder = "Assets/Art/Icons/Gear";
    private const string AddressPrefix = "items/icons/gear/";

    private static bool IsGearIcon(string path)
    {
        return path.StartsWith(IconFolder + "/", StringComparison.Ordinal)
            && path.EndsWith(".png", StringComparison.OrdinalIgnoreCase);
    }

    private void OnPreprocessTexture()
    {
        if (!IsGearIcon(assetPath)) return;
        TextureImporter importer = (TextureImporter)assetImporter;
        importer.textureType = TextureImporterType.Sprite;
        importer.spriteImportMode = SpriteImportMode.Single;
        importer.alphaIsTransparency = true;
        importer.mipmapEnabled = false;
        importer.sRGBTexture = true;
    }

    private static void OnPostprocessAllAssets(string[] imported, string[] deleted, string[] moved, string[] movedFrom)
    {
        List<string> icons = imported.Concat(moved).Where(IsGearIcon).ToList();
        if (icons.Count == 0) return;
        EditorApplication.delayCall += () => Register(icons);
    }

    [MenuItem("Tools/5KYears/Register Gear Icons")]
    public static void RegisterAll()
    {
        if (!AssetDatabase.IsValidFolder(IconFolder)) return;
        List<string> icons = AssetDatabase.FindAssets("t:Texture2D", new[] { IconFolder })
            .Select(AssetDatabase.GUIDToAssetPath)
            .Where(IsGearIcon)
            .ToList();
        Register(icons);
    }

    private static void Register(List<string> icons)
    {
        AddressableAssetSettings settings = AddressableAssetSettingsDefaultObject.Settings;
        if (settings == null)
        {
            Debug.LogWarning("[GearIcons] No Addressables settings; gear icons are not addressable.");
            return;
        }

        foreach (string iconPath in icons)
        {
            string guid = AssetDatabase.AssetPathToGUID(iconPath);
            if (string.IsNullOrEmpty(guid)) continue;
            string address = AddressPrefix + Path.GetFileNameWithoutExtension(iconPath);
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
        Debug.Log($"[GearIcons] Registered {icons.Count} gear icons under {AddressPrefix}");
    }
}
