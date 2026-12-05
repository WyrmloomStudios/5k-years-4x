using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

public static class BuildingCatalogInstaller
{
    private const string CorePrefabPath = BuildingPrefabInstaller.CorePrefabPath;
    private const string DefinitionFolder = "Assets/Buildings";
    private const string PrefabFolder = "Assets/Prefabs/Buildings/City";
    private const string MaterialFolder = "Assets/Materials/Buildings";
    private const string IconFolder = "Assets/Art/Icons/Buildings";
    private const string ModelPrefabFolder = "Assets/Prefabs/Buildings/Models";
    private const string ModelChildName = "Model";
    private const string ScenePath = "Assets/Scenes/Core.unity";

    private struct BuildingSpec
    {
        public string Id;
        public string DisplayName;
        public string ModelName;
        public Vector2 Footprint;
        public float Height;
        public Color Color;

        public BuildingSpec(string id, string displayName, float width, float depth, float height, Color color)
        {
            Id = id;
            DisplayName = displayName;
            ModelName = "City" + displayName.Replace(" ", string.Empty);
            Footprint = new Vector2(width, depth);
            Height = height;
            Color = color;
        }
    }

    private static readonly BuildingSpec[] Specs =
    {
        new BuildingSpec("castle", "Castle", 6f, 6f, 4f, new Color(0.62f, 0.62f, 0.66f)),
        new BuildingSpec("farm", "Farm", 4f, 4f, 1f, new Color(0.45f, 0.68f, 0.32f)),
        new BuildingSpec("lumber_mill", "Lumber Mill", 4f, 4f, 2f, new Color(0.55f, 0.37f, 0.2f)),
        new BuildingSpec("mine", "Mine", 4f, 4f, 2f, new Color(0.38f, 0.36f, 0.34f)),
        new BuildingSpec("iron_mine", "Iron Mine", 4f, 4f, 2f, new Color(0.5f, 0.54f, 0.6f)),
        new BuildingSpec("gold_vault", "Gold Vault", 3f, 3f, 2.5f, new Color(0.85f, 0.7f, 0.25f)),
        new BuildingSpec("barracks", "Barracks", 5f, 5f, 2.5f, new Color(0.7f, 0.2f, 0.2f)),
        new BuildingSpec("wall", "Wall", 6f, 2f, 2f, new Color(0.7f, 0.68f, 0.64f)),
        new BuildingSpec("academy", "Academy", 5f, 5f, 3f, new Color(0.25f, 0.4f, 0.7f)),
        new BuildingSpec("hospital", "Hospital", 5f, 5f, 2.5f, new Color(0.9f, 0.9f, 0.86f)),
        new BuildingSpec("smithy", "Smithy", 4f, 4f, 2f, new Color(0.8f, 0.45f, 0.15f)),
        new BuildingSpec("storehouse", "Storehouse", 4f, 4f, 2.5f, new Color(0.76f, 0.64f, 0.45f)),
        new BuildingSpec("path", "Path", 2f, 2f, 0.04f, new Color(0.55f, 0.52f, 0.48f)),
    };

    [MenuItem("Tools/5KYears/Generate Building Catalog")]
    public static void Generate()
    {
        GameObject core = AssetDatabase.LoadAssetAtPath<GameObject>(CorePrefabPath);
        if (core == null)
        {
            throw new InvalidDataException($"[BuildingCatalog] {CorePrefabPath} not found");
        }

        EnsureFolder(DefinitionFolder);
        EnsureFolder(PrefabFolder);
        EnsureFolder(MaterialFolder);

        Dictionary<string, BuildingDefinition> existing = LoadExistingDefinitions();
        List<BuildingDefinition> catalog = new List<BuildingDefinition>();
        foreach (BuildingSpec spec in Specs)
        {
            BuildingDefinition definition = existing.TryGetValue(spec.Id, out BuildingDefinition found)
                ? found
                : CreateDefinition(spec);
            FillDefinition(definition, spec, core);
            catalog.Add(definition);
        }
        AssetDatabase.SaveAssets();
        AssetDatabase.Refresh();

        List<string> definitionPaths = new List<string>(catalog.Count);
        foreach (BuildingDefinition definition in catalog)
        {
            string path = AssetDatabase.GetAssetPath(definition);
            if (string.IsNullOrEmpty(path))
            {
                throw new InvalidDataException($"[BuildingCatalog] definition '{definition.Id}' is not saved as an asset");
            }
            definitionPaths.Add(path);
        }
        RegisterCatalog(definitionPaths);
        Debug.Log($"[BuildingCatalog] {catalog.Count} building definitions registered");
    }

    private static Dictionary<string, BuildingDefinition> LoadExistingDefinitions()
    {
        Dictionary<string, BuildingDefinition> byId = new Dictionary<string, BuildingDefinition>();
        foreach (string guid in AssetDatabase.FindAssets("t:BuildingDefinition"))
        {
            BuildingDefinition definition = AssetDatabase.LoadAssetAtPath<BuildingDefinition>(AssetDatabase.GUIDToAssetPath(guid));
            if (definition != null && !string.IsNullOrEmpty(definition.Id) && !byId.ContainsKey(definition.Id))
                byId.Add(definition.Id, definition);
        }
        return byId;
    }

    private static BuildingDefinition CreateDefinition(BuildingSpec spec)
    {
        BuildingDefinition definition = ScriptableObject.CreateInstance<BuildingDefinition>();
        definition.Id = spec.Id;
        definition.DisplayName = spec.DisplayName;
        AssetDatabase.CreateAsset(definition, $"{DefinitionFolder}/{spec.DisplayName.Replace(" ", string.Empty)}.asset");
        return definition;
    }

    private static void FillDefinition(BuildingDefinition definition, BuildingSpec spec, GameObject core)
    {
        if (string.IsNullOrEmpty(definition.DisplayName)) definition.DisplayName = spec.DisplayName;
        definition.Footprint = spec.Footprint;
        definition.Padding = 0f;
        if (definition.Prefabs == null) definition.Prefabs = new List<FactionPrefab>();
        if (definition.Prefabs.Count == 0) definition.Prefabs.Add(new FactionPrefab { Faction = default });

        FactionPrefab entry = definition.Prefabs[0];
        if (entry.Prefab == null) entry.Prefab = BuildPlaceholderPrefab(spec, core);
        else Reshape(entry.Prefab, AssetDatabase.GetAssetPath(entry.Prefab), spec);
        if (entry.UiImage == null) entry.UiImage = AssetDatabase.LoadAssetAtPath<Sprite>($"{IconFolder}/{spec.Id}.png");
        EditorUtility.SetDirty(definition);
    }

    private static GameObject BuildPlaceholderPrefab(BuildingSpec spec, GameObject core)
    {
        string prefabPath = $"{PrefabFolder}/{spec.DisplayName.Replace(" ", string.Empty)}.prefab";
        GameObject alreadyBuilt = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath);
        if (alreadyBuilt != null) return Reshape(alreadyBuilt, prefabPath, spec);

        GameObject instance = (GameObject)PrefabUtility.InstantiatePrefab(core);
        Transform body = BuildingPrefabInstaller.BodyOf(instance);
        Shape(instance, spec);

        MeshRenderer meshRenderer = body.GetComponent<MeshRenderer>();
        if (meshRenderer != null && meshRenderer.sharedMaterial != null)
        {
            string materialPath = $"{MaterialFolder}/{spec.Id}.mat";
            Material material = AssetDatabase.LoadAssetAtPath<Material>(materialPath);
            if (material == null)
            {
                material = new Material(meshRenderer.sharedMaterial) { color = spec.Color };
                AssetDatabase.CreateAsset(material, materialPath);
            }
            meshRenderer.sharedMaterial = material;
        }

        BuildingSelectable selectable = instance.GetComponent<BuildingSelectable>();
        if (selectable != null)
            selectable.actions = new List<BuildingSelectableActions> { BuildingSelectableActions.Upgrade };

        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(instance, prefabPath);
        Object.DestroyImmediate(instance);
        return prefab;
    }

    private static GameObject Reshape(GameObject prefab, string prefabPath, BuildingSpec spec)
    {
        GameObject root = PrefabUtility.LoadPrefabContents(prefabPath);
        try
        {
            Shape(root, spec);
            PrefabUtility.SaveAsPrefabAsset(root, prefabPath);
        }
        finally
        {
            PrefabUtility.UnloadPrefabContents(root);
        }
        return prefab;
    }

    private static void Shape(GameObject root, BuildingSpec spec)
    {
        Transform body = BuildingPrefabInstaller.BodyOf(root);
        Transform previous = root.transform.Find(ModelChildName);
        if (previous != null) Object.DestroyImmediate(previous.gameObject);

        MeshRenderer placeholder = body.GetComponent<MeshRenderer>();
        BoxCollider collider = body.GetComponent<BoxCollider>();
        GameObject modelPrefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{ModelPrefabFolder}/{spec.ModelName}.prefab");
        if (modelPrefab == null)
        {
            body.localScale = new Vector3(spec.Footprint.x * 0.9f, spec.Height, spec.Footprint.y * 0.9f);
            if (placeholder != null) placeholder.enabled = true;
            if (collider == null) collider = body.gameObject.AddComponent<BoxCollider>();
            collider.center = Vector3.zero;
            collider.size = Vector3.one;
            return;
        }

        GameObject model = (GameObject)PrefabUtility.InstantiatePrefab(modelPrefab, root.transform);
        model.name = ModelChildName;
        model.transform.localPosition = Vector3.zero;
        model.transform.localRotation = Quaternion.identity;
        model.transform.localScale = Vector3.one;
        foreach (Transform child in model.GetComponentsInChildren<Transform>(true)) child.gameObject.layer = root.layer;
        if (model.GetComponent<Collider>() == null)
        {
            throw new InvalidDataException($"[BuildingCatalog] {spec.ModelName}.prefab has no collider; rebuild it with a box collider");
        }

        body.localScale = Vector3.one;
        if (placeholder != null) placeholder.enabled = false;
        if (collider != null) Object.DestroyImmediate(collider);
    }

    private static void RegisterCatalog(List<string> definitionPaths)
    {
        Scene scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
        List<BuildingDefinition> catalog = new List<BuildingDefinition>(definitionPaths.Count);
        foreach (string path in definitionPaths)
        {
            BuildingDefinition definition = AssetDatabase.LoadAssetAtPath<BuildingDefinition>(path);
            if (definition == null)
            {
                throw new InvalidDataException($"[BuildingCatalog] {path} could not be loaded after opening {ScenePath}");
            }
            catalog.Add(definition);
        }
        BuildingManager manager = null;
        foreach (GameObject root in scene.GetRootGameObjects())
        {
            manager = root.GetComponentInChildren<BuildingManager>(true);
            if (manager != null) break;
        }
        if (manager == null)
        {
            throw new InvalidDataException($"[BuildingCatalog] BuildingManager not found in {ScenePath}");
        }

        SerializedObject serialized = new SerializedObject(manager);
        SerializedProperty property = serialized.FindProperty("catalog");
        property.arraySize = catalog.Count;
        for (int index = 0; index < catalog.Count; index++)
            property.GetArrayElementAtIndex(index).objectReferenceValue = catalog[index];
        serialized.ApplyModifiedPropertiesWithoutUndo();

        SerializedProperty saved = new SerializedObject(manager).FindProperty("catalog");
        for (int index = 0; index < catalog.Count; index++)
        {
            if (saved.GetArrayElementAtIndex(index).objectReferenceValue == null)
            {
                throw new InvalidDataException($"[BuildingCatalog] '{catalog[index].Id}' did not register on BuildingManager");
            }
        }

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
    }

    private static void EnsureFolder(string folder)
    {
        if (AssetDatabase.IsValidFolder(folder)) return;
        string parent = Path.GetDirectoryName(folder)?.Replace('\\', '/');
        if (!string.IsNullOrEmpty(parent)) EnsureFolder(parent);
        AssetDatabase.CreateFolder(parent, Path.GetFileName(folder));
    }
}
