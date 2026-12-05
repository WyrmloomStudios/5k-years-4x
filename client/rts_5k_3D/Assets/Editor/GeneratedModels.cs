using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.AddressableAssets;
using UnityEditor.AddressableAssets.Settings;
using UnityEngine;
using Object = UnityEngine.Object;

public class GeneratedModels : AssetPostprocessor
{
    public const string ModelsRoot = "Assets/Models";
    public const string NodeShellPath = "Assets/Prefabs/Nodes/Node.prefab";
    public const string NodePrefabFolder = "Assets/Prefabs/Nodes";

    private static readonly Dictionary<string, (string models, string prefabs)> CategoryFolders =
        new Dictionary<string, (string, string)>
        {
            { "building", ("Assets/Models/Buildings", "Assets/Prefabs/Buildings/Models") },
            { "node", ("Assets/Models/ResourceNodes", "Assets/Prefabs/Nodes/Models") },
            { "unit", ("Assets/Models/Units", "Assets/Prefabs/Units") },
            { "npc", ("Assets/Models/Npcs", "Assets/Prefabs/Npcs/Models") },
            { "prop", ("Assets/Models/Props", "Assets/Prefabs/Props") },
        };

    public static string ModelFolderFor(string category, string name)
    {
        return $"{FoldersFor(category).models}/{name}";
    }

    public static string PrefabFolderFor(string category)
    {
        return FoldersFor(category).prefabs;
    }

    private static (string models, string prefabs) FoldersFor(string category)
    {
        return CategoryFolders.TryGetValue(category ?? "prop", out (string, string) folders)
            ? folders
            : CategoryFolders["prop"];
    }

    [Serializable]
    private class Manifest
    {
        public string name;
        public string collider = "box";
        public string category = "prop";
        public float[] size;
        public Textures textures;
        public string notes;
        public string addressableKey;
        public float footprint;
        public MaterialOverride[] materialOverrides;
    }

    [Serializable]
    private class MaterialOverride
    {
        public string renderer;
        public string material;
    }

    [Serializable]
    private class Textures
    {
        public string albedo;
        public string normal;
        public string metallic;
    }

    private static readonly Dictionary<string, bool> ManifestFolderCache = new Dictionary<string, bool>();

    private static bool IsGenerated(string path)
    {
        path = path.Replace('\\', '/');
        if (!path.StartsWith(ModelsRoot + "/", StringComparison.Ordinal)) return false;
        string folder = Path.GetDirectoryName(path)?.Replace('\\', '/') ?? "";
        if (!ManifestFolderCache.TryGetValue(folder, out bool hasManifest))
        {
            hasManifest = Directory.Exists(folder) && Directory.GetFiles(folder, "*.model.json").Length > 0;
            ManifestFolderCache[folder] = hasManifest;
        }
        return hasManifest;
    }

    private void OnPreprocessTexture()
    {
        if (!IsGenerated(assetPath)) return;
        TextureImporter importer = (TextureImporter)assetImporter;
        string fileName = Path.GetFileNameWithoutExtension(assetPath);
        importer.maxTextureSize = 4096;
        importer.mipmapEnabled = true;
        if (fileName.EndsWith("_Normal", StringComparison.Ordinal))
        {
            importer.textureType = TextureImporterType.NormalMap;
        }
        else if (fileName.EndsWith("_MetallicSmoothness", StringComparison.Ordinal))
        {
            importer.textureType = TextureImporterType.Default;
            importer.sRGBTexture = false;
            importer.alphaSource = TextureImporterAlphaSource.FromInput;
        }
        else
        {
            importer.textureType = TextureImporterType.Default;
            importer.sRGBTexture = true;
            importer.alphaIsTransparency = false;
        }
    }

    private void OnPreprocessModel()
    {
        if (!IsGenerated(assetPath)) return;
        ModelImporter importer = (ModelImporter)assetImporter;
        importer.materialImportMode = ModelImporterMaterialImportMode.None;
        importer.importAnimation = false;
        importer.animationType = ModelImporterAnimationType.None;
        importer.importCameras = false;
        importer.importLights = false;
        importer.useFileScale = true;
        importer.bakeAxisConversion = true;
    }

    private static void OnPostprocessAllAssets(string[] imported, string[] deleted, string[] moved, string[] movedFrom)
    {
        ManifestFolderCache.Clear();
        HashSet<string> folders = new HashSet<string>();
        foreach (string path in imported)
        {
            if (!IsGenerated(path)) continue;
            if (path.EndsWith(".model.json", StringComparison.Ordinal) || path.EndsWith(".fbx", StringComparison.OrdinalIgnoreCase))
            {
                folders.Add(Path.GetDirectoryName(path).Replace('\\', '/'));
            }
        }
        if (folders.Count == 0) return;
        EditorApplication.delayCall += () =>
        {
            foreach (string folder in folders) Build(folder);
        };
    }

    [MenuItem("Tools/5KYears/Rebuild Generated Models")]
    public static void RebuildAll()
    {
        if (!AssetDatabase.IsValidFolder(ModelsRoot)) return;
        ManifestFolderCache.Clear();
        int rebuiltCount = 0;
        foreach (string file in Directory.GetFiles(ModelsRoot, "*.model.json", SearchOption.AllDirectories))
        {
            if (Build(Path.GetDirectoryName(file).Replace('\\', '/'))) rebuiltCount++;
        }
        Debug.Log($"Rebuilt {rebuiltCount} generated model(s) under {ModelsRoot}.");
    }

    public static bool Build(string folder)
    {
        string manifestPath = null;
        foreach (string file in Directory.GetFiles(folder, "*.model.json"))
        {
            manifestPath = file.Replace('\\', '/');
            break;
        }
        if (manifestPath == null) return false;

        Manifest manifest = JsonUtility.FromJson<Manifest>(File.ReadAllText(manifestPath));
        if (manifest == null || string.IsNullOrEmpty(manifest.name))
        {
            Debug.LogWarning($"{manifestPath}: no name.");
            return false;
        }

        GameObject model = AssetDatabase.LoadAssetAtPath<GameObject>($"{folder}/{manifest.name}.fbx");
        if (model == null)
        {
            Debug.LogWarning($"{folder}: {manifest.name}.fbx isn't imported yet.");
            return false;
        }

        Material material = EnsureMaterial(folder, $"M_{manifest.name}", manifest.textures);
        GameObject prefab = EnsurePrefab(manifest, model, material);
        LinkCastleTiers(manifest.name, prefab);
        if (manifest.category == "node") BuildNodePrefab(manifest, prefab);
        Debug.Log($"Generated model {manifest.name}: {AssetDatabase.GetAssetPath(prefab)} ({manifest.collider} collider).", prefab);
        return true;
    }

    private static Material EnsureMaterial(string folder, string materialName, Textures textures)
    {
        string path = $"{folder}/{materialName}.mat";
        Shader shader = Shader.Find("Universal Render Pipeline/Lit");
        Material material = AssetDatabase.LoadAssetAtPath<Material>(path);
        if (material == null)
        {
            material = new Material(shader) { name = materialName };
            AssetDatabase.CreateAsset(material, path);
        }
        else if (material.shader != shader)
        {
            material.shader = shader;
        }

        Texture2D albedo = LoadTexture(folder, textures?.albedo);
        Texture2D normal = LoadTexture(folder, textures?.normal);
        Texture2D metallic = LoadTexture(folder, textures?.metallic);

        material.SetTexture("_BaseMap", albedo);
        material.SetColor("_BaseColor", Color.white);
        material.SetTexture("_BumpMap", normal);
        material.SetFloat("_BumpScale", 1f);
        if (normal != null) material.EnableKeyword("_NORMALMAP");
        else material.DisableKeyword("_NORMALMAP");
        material.SetTexture("_MetallicGlossMap", metallic);
        material.SetFloat("_Smoothness", 1f);
        material.SetFloat("_SmoothnessTextureChannel", 0f);
        if (metallic != null) material.EnableKeyword("_METALLICSPECGLOSSMAP");
        else material.DisableKeyword("_METALLICSPECGLOSSMAP");
        material.enableInstancing = true;
        EditorUtility.SetDirty(material);
        AssetDatabase.SaveAssetIfDirty(material);
        return material;
    }

    private static Texture2D LoadTexture(string folder, string fileName)
    {
        if (string.IsNullOrEmpty(fileName)) return null;
        return AssetDatabase.LoadAssetAtPath<Texture2D>($"{folder}/{fileName}");
    }

    private static Material OverrideMaterial(Manifest manifest, string rendererName)
    {
        if (manifest.materialOverrides == null) return null;
        foreach (MaterialOverride entry in manifest.materialOverrides)
        {
            if (entry == null || entry.renderer != rendererName) continue;
            Material material = AssetDatabase.LoadAssetAtPath<Material>(entry.material);
            if (material == null) Debug.LogWarning($"{manifest.name}: material override {entry.material} for {rendererName} is not imported yet.");
            return material;
        }
        return null;
    }

    private static GameObject EnsurePrefab(Manifest manifest, GameObject model, Material material)
    {
        string prefabFolder = PrefabFolderFor(manifest.category);
        EnsureFolder(prefabFolder);
        string path = $"{prefabFolder}/{manifest.name}.prefab";
        GameObject root = new GameObject(manifest.name);
        try
        {
            GameObject meshObject = (GameObject)PrefabUtility.InstantiatePrefab(model);
            meshObject.name = "Model";
            meshObject.transform.SetParent(root.transform, false);
            foreach (Renderer meshRenderer in meshObject.GetComponentsInChildren<Renderer>())
            {
                Material assigned = OverrideMaterial(manifest, meshRenderer.gameObject.name) ?? material;
                Material[] materials = meshRenderer.sharedMaterials;
                for (int index = 0; index < materials.Length; index++) materials[index] = assigned;
                meshRenderer.sharedMaterials = materials.Length > 0 ? materials : new[] { assigned };
            }
            AddCollider(root, meshObject, manifest.collider);
            return PrefabUtility.SaveAsPrefabAsset(root, path);
        }
        finally
        {
            Object.DestroyImmediate(root);
        }
    }

    private static void AddCollider(GameObject root, GameObject meshObject, string kind)
    {
        Renderer[] renderers = meshObject.GetComponentsInChildren<Renderer>();
        if (renderers.Length == 0 || kind == "none") return;
        Bounds bounds = renderers[0].bounds;
        foreach (Renderer meshRenderer in renderers) bounds.Encapsulate(meshRenderer.bounds);
        Vector3 centre = root.transform.InverseTransformPoint(bounds.center);
        switch (kind)
        {
            case "capsule":
            {
                CapsuleCollider capsule = root.AddComponent<CapsuleCollider>();
                capsule.direction = 1;
                capsule.radius = Mathf.Max(bounds.extents.x, bounds.extents.z);
                capsule.height = Mathf.Max(bounds.size.y, capsule.radius * 2f);
                capsule.center = centre;
                break;
            }
            case "mesh":
                foreach (MeshFilter meshFilter in meshObject.GetComponentsInChildren<MeshFilter>())
                {
                    meshFilter.gameObject.AddComponent<MeshCollider>().sharedMesh = meshFilter.sharedMesh;
                }
                break;
            default:
            {
                BoxCollider box = root.AddComponent<BoxCollider>();
                box.size = bounds.size;
                box.center = centre;
                break;
            }
        }
    }

    private static void LinkCastleTiers(string modelName, GameObject prefab)
    {
        foreach (string guid in AssetDatabase.FindAssets("t:CastleVisualCatalog"))
        {
            CastleVisualCatalog catalog = AssetDatabase.LoadAssetAtPath<CastleVisualCatalog>(AssetDatabase.GUIDToAssetPath(guid));
            if (catalog == null) continue;
            bool changed = false;
            foreach (CastleTierVisual tier in catalog.Tiers)
            {
                if (tier.generatedModelName != modelName || tier.prefab == prefab) continue;
                tier.prefab = prefab;
                changed = true;
            }
            if (!changed) continue;
            EditorUtility.SetDirty(catalog);
            AssetDatabase.SaveAssetIfDirty(catalog);
            Debug.Log($"Castle tiers in {catalog.name} now use {modelName}.", catalog);
        }
    }

    private static void BuildNodePrefab(Manifest manifest, GameObject modelPrefab)
    {
        GameObject shell = AssetDatabase.LoadAssetAtPath<GameObject>(NodeShellPath);
        if (shell == null)
        {
            Debug.LogWarning($"{manifest.name}: no node shell at {NodeShellPath}.");
            return;
        }

        EnsureFolder(NodePrefabFolder);
        string path = $"{NodePrefabFolder}/{manifest.name}.prefab";
        GameObject node = (GameObject)PrefabUtility.InstantiatePrefab(shell);
        try
        {
            node.name = manifest.name;
            MeshRenderer placeholder = node.GetComponent<MeshRenderer>();
            if (placeholder != null) placeholder.enabled = false;
            GameObject model = (GameObject)PrefabUtility.InstantiatePrefab(modelPrefab, node.transform);
            model.name = "Model";
            float scale = FitScale(model, manifest.footprint);
            model.transform.localScale = Vector3.one * scale;

            BoxCollider clickArea = node.GetComponent<BoxCollider>();
            if (clickArea != null && manifest.footprint > 0f)
            {
                float width = manifest.footprint * 0.8f;
                float height = Mathf.Max(1f, manifest.size != null && manifest.size.Length > 1 ? manifest.size[1] * scale : 1f);
                clickArea.size = new Vector3(width, height, width);
                clickArea.center = new Vector3(0f, height * 0.5f, 0f);
            }

            GameObject saved = PrefabUtility.SaveAsPrefabAsset(node, path);
            Debug.Log($"Node prefab {manifest.name}: {path}.", saved);
        }
        finally
        {
            Object.DestroyImmediate(node);
        }

        if (!string.IsNullOrEmpty(manifest.addressableKey)) RegisterAddress(path, manifest.addressableKey);
    }

    private static float FitScale(GameObject model, float footprint)
    {
        if (footprint <= 0f) return 1f;
        Renderer[] renderers = model.GetComponentsInChildren<Renderer>();
        if (renderers.Length == 0) return 1f;
        Bounds bounds = renderers[0].bounds;
        foreach (Renderer modelRenderer in renderers) bounds.Encapsulate(modelRenderer.bounds);
        float widest = Mathf.Max(bounds.size.x, bounds.size.z);
        return widest > 0f ? footprint / widest : 1f;
    }

    public static void RegisterAddress(string assetPath, string address)
    {
        AddressableAssetSettings settings = AddressableAssetSettingsDefaultObject.Settings;
        if (settings == null)
        {
            Debug.LogWarning($"No Addressables settings: {assetPath} isn't addressable as {address}.");
            return;
        }

        string guid = AssetDatabase.AssetPathToGUID(assetPath);
        foreach (AddressableAssetGroup group in settings.groups)
        {
            if (group == null) continue;
            foreach (AddressableAssetEntry stale in group.entries.Where(entry => entry.address == address && entry.guid != guid).ToList())
            {
                Debug.Log($"Address {address} moves from {stale.AssetPath} to {assetPath}.");
                settings.RemoveAssetEntry(stale.guid);
            }
        }

        AddressableAssetEntry addressed = settings.CreateOrMoveEntry(guid, settings.DefaultGroup);
        addressed.address = address;
        settings.SetDirty(AddressableAssetSettings.ModificationEvent.EntryModified, addressed, true);
        AssetDatabase.SaveAssets();
    }

    private static void EnsureFolder(string folder)
    {
        if (AssetDatabase.IsValidFolder(folder)) return;
        string parent = Path.GetDirectoryName(folder).Replace('\\', '/');
        EnsureFolder(parent);
        AssetDatabase.CreateFolder(parent, Path.GetFileName(folder));
    }
}
