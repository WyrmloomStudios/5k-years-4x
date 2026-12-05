using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using Unity.AI.Navigation;
using UnityEngine;
using UnityEngine.AI;
using UnityEngine.SceneManagement;
using Object = UnityEngine.Object;

public static class KingdomTerrainInstaller
{
    private const string ScenePath = "Assets/Scenes/Kingdom.unity";
    private const string CoreScenePath = "Assets/Scenes/Core.unity";
    private const string TextureFolder = "Assets/Art/Textures/Terrain";
    private const string MaterialFolder = "Assets/Materials/Terrain";
    private const string MeshFolder = "Assets/Models/Terrain";
    private const string PrefabFolder = "Assets/Prefabs/Terrain";
    private const string TerrainRootName = "Terrain";
    private const string LegacyGroundName = "Cube";
    private const string BuildingsContainerName = "Buildings";
    private const int GroundLayer = 3;
    private const int SelectableLayer = 6;
    private const string NavigationRootName = "Navigation";
    private const float NavigationMargin = 6f;
    private const int Seed = 5000;

    private const float GroundSize = 240f;
    private const float GroundThickness = 1f;
    private const float RoadLift = 0.015f;

    private const float WallSetback = 2f;
    private const float WallThickness = 1.6f;
    private const float WallHeight = 3.2f;
    private const float MerlonSize = 0.6f;
    private const float MerlonHeight = 0.7f;
    private const float MerlonSpacing = 1.5f;
    private const float TowerRadius = 2.2f;
    private const float TowerHeight = 4.6f;
    private const float TowerCapHeight = 0.4f;
    private const float TowerCapOverhang = 0.3f;
    private const int TowerSegments = 24;
    private const float GateWidth = 6f;
    private const float GateTowerSize = 2.4f;
    private const float GateTowerHeight = 5f;
    private const float LintelHeight = 1f;
    private const float GateDoorThickness = 0.25f;
    private const float RoadWidth = 7f;

    private const float StoneMetersPerTile = 4f;
    private const float GrassMetersPerTile = 8f;
    private const float RoadMetersPerTile = 6f;

    private const int TreeCount = 80;
    private const int RockCount = 30;
    private const int BushCount = 45;
    private const float DecorMargin = 8f;
    private const float DecorExtent = 110f;
    private const float TreeSpacing = 3.5f;
    private const float RoadClearance = 1.5f;

    private const StaticEditorFlags StaticFlags =
        StaticEditorFlags.BatchingStatic | StaticEditorFlags.OccludeeStatic | StaticEditorFlags.ReflectionProbeStatic;

    private struct Palette
    {
        public Material Grass;
        public Material Road;
        public Material Stone;
        public Material Wood;
        public Material Trunk;
        public Material Canopy;
        public Material Rock;
        public Material Bush;
    }

    [MenuItem("Tools/5KYears/Build Kingdom Terrain")]
    public static void Build()
    {
        AssetDatabase.Refresh();
        foreach (string folder in new[] { MaterialFolder, MeshFolder, PrefabFolder })
            EnsureFolder(folder);

        ConfigureTextureImports();
        Vector2 courtyard = ReadCityBounds();
        Palette palette = BuildPalette(courtyard);

        Scene scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
        RemoveLegacyObjects(scene);
        ResetBuildingsContainer(scene);

        GameObject root = new GameObject(TerrainRootName);
        BuildGround(root.transform, palette);
        BuildRoad(root.transform, palette, courtyard);
        BuildWalls(root.transform, palette, courtyard);
        BuildDecor(root.transform, palette, courtyard);
        BuildNavigation(courtyard);
        MarkStatic(root);

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        AssetDatabase.SaveAssets();
        Debug.Log($"[KingdomTerrain] Built ground, level 1 walls around the {courtyard.x}x{courtyard.y} build area, road and decorations in {ScenePath}");
    }

    private static void ConfigureTextureImports()
    {
        if (!AssetDatabase.IsValidFolder(TextureFolder))
            throw new InvalidDataException($"[KingdomTerrain] {TextureFolder} is missing; generate the textures first");

        foreach (string guid in AssetDatabase.FindAssets("t:Texture2D", new[] { TextureFolder }))
        {
            string path = AssetDatabase.GUIDToAssetPath(guid);
            TextureImporter importer = AssetImporter.GetAtPath(path) as TextureImporter;
            if (importer == null) continue;
            bool isNormal = Path.GetFileNameWithoutExtension(path).EndsWith("_Normal", StringComparison.Ordinal);
            TextureImporterType wantedType = isNormal ? TextureImporterType.NormalMap : TextureImporterType.Default;
            bool changed = importer.textureType != wantedType
                || importer.wrapMode != TextureWrapMode.Repeat
                || importer.maxTextureSize != 1024
                || !importer.mipmapEnabled
                || (!isNormal && !importer.sRGBTexture);
            if (!changed) continue;
            importer.textureType = wantedType;
            importer.wrapMode = TextureWrapMode.Repeat;
            importer.maxTextureSize = 1024;
            importer.mipmapEnabled = true;
            if (!isNormal) importer.sRGBTexture = true;
            importer.SaveAndReimport();
        }
    }

    public static Vector2 ReadCityBounds()
    {
        Scene core = EditorSceneManager.OpenScene(CoreScenePath, OpenSceneMode.Single);
        try
        {
            foreach (GameObject root in core.GetRootGameObjects())
            {
                BuildingManager manager = root.GetComponentInChildren<BuildingManager>(true);
                if (manager == null) continue;
                SerializedProperty size = new SerializedObject(manager).FindProperty("cityBoundsSize");
                return size != null ? size.vector2Value : new Vector2(60f, 60f);
            }
        }
        finally
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        }
        throw new InvalidDataException($"[KingdomTerrain] BuildingManager not found in {CoreScenePath}");
    }

    private static void BuildNavigation(Vector2 courtyard)
    {
        GameObject existing = GameObject.Find(NavigationRootName);
        if (existing != null) Object.DestroyImmediate(existing);

        GameObject navigation = new GameObject(NavigationRootName);
        NavMeshSurface surface = navigation.AddComponent<NavMeshSurface>();
        surface.collectObjects = CollectObjects.Volume;
        surface.center = Vector3.zero;
        surface.size = new Vector3(courtyard.x + NavigationMargin * 2f, 20f, courtyard.y + NavigationMargin * 2f);
        surface.layerMask = (1 << GroundLayer) | (1 << 0) | (1 << SelectableLayer);
        surface.useGeometry = NavMeshCollectGeometry.PhysicsColliders;
        surface.defaultArea = 0;
        navigation.AddComponent<KingdomNavMesh>();

        VillagerSpawner spawner = navigation.AddComponent<VillagerSpawner>();
        GameObject villager = AssetDatabase.LoadAssetAtPath<GameObject>(VillagerInstaller.PrefabPath);
        if (villager == null) Debug.LogWarning($"[KingdomTerrain] {VillagerInstaller.PrefabPath} missing; run Tools > 5KYears > Build Villager, then rerun");
        UiBuild.Set(spawner, "villagerPrefab", villager);
        UiBuild.Set(spawner, "wanderSubtree", AssetDatabase.LoadAssetAtPath<ScriptableObject>(VillagerInstaller.WanderSubtreePath));
        UiBuild.Set(spawner, "patrolSubtree", AssetDatabase.LoadAssetAtPath<ScriptableObject>(VillagerInstaller.PatrolSubtreePath));
    }

    private static Palette BuildPalette(Vector2 courtyard)
    {
        float roadLength = DecorExtent + 10f - courtyard.y * 0.5f;
        return new Palette
        {
            Grass = TexturedMaterial("Grass", "Grass", Vector2.one * (GroundSize / GrassMetersPerTile), 0.08f),
            Road = TexturedMaterial("Road", "Road", new Vector2(RoadWidth, roadLength) / RoadMetersPerTile, 0.1f),
            Stone = TexturedMaterial("StoneWall", "StoneWall", Vector2.one, 0.18f),
            Wood = ColorMaterial("Wood", new Color(0.33f, 0.21f, 0.11f), 0.25f),
            Trunk = ColorMaterial("TreeTrunk", new Color(0.36f, 0.25f, 0.15f), 0.15f),
            Canopy = ColorMaterial("TreeCanopy", new Color(0.16f, 0.36f, 0.14f), 0.1f),
            Rock = ColorMaterial("Rock", new Color(0.47f, 0.46f, 0.44f), 0.2f),
            Bush = ColorMaterial("Bush", new Color(0.25f, 0.45f, 0.18f), 0.1f),
        };
    }

    public static Material TexturedMaterial(string name, string texturePrefix, Vector2 tiling, float smoothness)
    {
        Material material = EnsureMaterial(name);
        Texture2D albedo = AssetDatabase.LoadAssetAtPath<Texture2D>($"{TextureFolder}/{texturePrefix}_Albedo.png");
        Texture2D normal = AssetDatabase.LoadAssetAtPath<Texture2D>($"{TextureFolder}/{texturePrefix}_Normal.png");
        if (albedo == null) throw new InvalidDataException($"[KingdomTerrain] {TextureFolder}/{texturePrefix}_Albedo.png is missing");
        material.SetTexture("_BaseMap", albedo);
        material.SetColor("_BaseColor", Color.white);
        material.SetTextureScale("_BaseMap", tiling);
        material.SetTexture("_BumpMap", normal);
        material.SetFloat("_BumpScale", 1f);
        if (normal != null) material.EnableKeyword("_NORMALMAP");
        else material.DisableKeyword("_NORMALMAP");
        material.SetFloat("_Smoothness", smoothness);
        material.SetFloat("_Metallic", 0f);
        EditorUtility.SetDirty(material);
        return material;
    }

    private static Material ColorMaterial(string name, Color color, float smoothness)
    {
        Material material = EnsureMaterial(name);
        material.SetTexture("_BaseMap", null);
        material.SetColor("_BaseColor", color);
        material.SetTexture("_BumpMap", null);
        material.DisableKeyword("_NORMALMAP");
        material.SetFloat("_Smoothness", smoothness);
        material.SetFloat("_Metallic", 0f);
        EditorUtility.SetDirty(material);
        return material;
    }

    private static Material EnsureMaterial(string name)
    {
        string path = $"{MaterialFolder}/{name}.mat";
        Shader shader = Shader.Find("Universal Render Pipeline/Lit");
        if (shader == null) throw new InvalidDataException("[KingdomTerrain] URP Lit shader not found");
        Material material = AssetDatabase.LoadAssetAtPath<Material>(path);
        if (material == null)
        {
            material = new Material(shader) { name = name };
            AssetDatabase.CreateAsset(material, path);
        }
        else if (material.shader != shader)
        {
            material.shader = shader;
        }
        material.enableInstancing = true;
        return material;
    }

    private static void RemoveLegacyObjects(Scene scene)
    {
        foreach (GameObject root in scene.GetRootGameObjects())
        {
            if (root.name != TerrainRootName && root.name != LegacyGroundName) continue;
            Object.DestroyImmediate(root);
        }
    }

    private static void ResetBuildingsContainer(Scene scene)
    {
        foreach (GameObject root in scene.GetRootGameObjects())
        {
            if (root.name != BuildingsContainerName) continue;
            root.transform.position = Vector3.zero;
            root.transform.rotation = Quaternion.identity;
            root.transform.localScale = Vector3.one;
        }
    }

    private static void BuildGround(Transform parent, Palette palette)
    {
        GameObject ground = Primitive(PrimitiveType.Plane, "Ground", parent, palette.Grass);
        ground.layer = GroundLayer;
        ground.transform.localScale = new Vector3(GroundSize / 10f, 1f, GroundSize / 10f);
        BoxCollider collider = ground.AddComponent<BoxCollider>();
        collider.center = new Vector3(0f, -GroundThickness * 0.5f / ground.transform.localScale.y, 0f);
        collider.size = new Vector3(10f, GroundThickness, 10f);
    }

    private static void BuildRoad(Transform parent, Palette palette, Vector2 courtyard)
    {
        float start = -courtyard.y * 0.5f;
        float end = -(DecorExtent + 10f);
        float length = start - end;
        GameObject road = Primitive(PrimitiveType.Plane, "Road", parent, palette.Road);
        road.transform.localPosition = new Vector3(0f, RoadLift, (start + end) * 0.5f);
        road.transform.localScale = new Vector3(RoadWidth / 10f, 1f, length / 10f);
    }

    private static void BuildWalls(Transform parent, Palette palette, Vector2 courtyard)
    {
        GameObject walls = Child("Walls", parent);
        float lineX = courtyard.x * 0.5f + WallSetback + WallThickness * 0.5f;
        float lineZ = courtyard.y * 0.5f + WallSetback + WallThickness * 0.5f;
        float lengthX = lineX * 2f + WallThickness;
        float lengthZ = lineZ * 2f + WallThickness;

        Mesh merlon = Keep(TerrainMeshes.Box("Merlon", new Vector3(MerlonSize, MerlonHeight, MerlonSize), StoneMetersPerTile));
        Mesh northWall = Keep(TerrainMeshes.Box("WallNorth", new Vector3(lengthX, WallHeight, WallThickness), StoneMetersPerTile));
        Mesh sideWall = Keep(TerrainMeshes.Box("WallSide", new Vector3(lengthZ, WallHeight, WallThickness), StoneMetersPerTile));

        Segment(walls, "North", northWall, merlon, palette.Stone, new Vector3(0f, 0f, lineZ), 0f, lengthX);
        Segment(walls, "East", sideWall, merlon, palette.Stone, new Vector3(lineX, 0f, 0f), 90f, lengthZ);
        Segment(walls, "West", sideWall, merlon, palette.Stone, new Vector3(-lineX, 0f, 0f), -90f, lengthZ);

        float gateHalf = GateWidth * 0.5f + GateTowerSize;
        float gateSideLength = lineX + WallThickness * 0.5f - gateHalf;
        Mesh gateSide = Keep(TerrainMeshes.Box("WallGateSide", new Vector3(gateSideLength, WallHeight, WallThickness), StoneMetersPerTile));
        float sideCentre = gateHalf + gateSideLength * 0.5f;
        Segment(walls, "SouthEast", gateSide, merlon, palette.Stone, new Vector3(sideCentre, 0f, -lineZ), 180f, gateSideLength);
        Segment(walls, "SouthWest", gateSide, merlon, palette.Stone, new Vector3(-sideCentre, 0f, -lineZ), 180f, gateSideLength);

        Mesh tower = Keep(TerrainMeshes.Cylinder("Tower", TowerRadius, TowerHeight, TowerSegments, StoneMetersPerTile));
        Mesh towerCap = Keep(TerrainMeshes.Cylinder("TowerCap", TowerRadius + TowerCapOverhang, TowerCapHeight, TowerSegments, StoneMetersPerTile));
        foreach ((string name, float x, float z) in new[] { ("NorthEast", lineX, lineZ), ("NorthWest", -lineX, lineZ), ("SouthEast", lineX, -lineZ), ("SouthWest", -lineX, -lineZ) })
        {
            GameObject corner = Child($"Tower{name}", walls.transform);
            corner.transform.localPosition = new Vector3(x, 0f, z);
            MeshObject("Shaft", corner.transform, tower, palette.Stone, Vector3.zero);
            MeshObject("Cap", corner.transform, towerCap, palette.Stone, new Vector3(0f, TowerHeight, 0f));
        }

        BuildGate(walls.transform, palette, lineZ);
    }

    private static void Segment(GameObject walls, string name, Mesh body, Mesh merlon, Material stone, Vector3 position, float yaw, float length)
    {
        GameObject segment = Child($"Wall{name}", walls.transform);
        segment.transform.localPosition = position;
        segment.transform.localRotation = Quaternion.Euler(0f, yaw, 0f);
        MeshObject("Body", segment.transform, body, stone, Vector3.zero);

        GameObject crown = Child("Merlons", segment.transform);
        int count = Mathf.Max(1, Mathf.FloorToInt(length / MerlonSpacing));
        float span = (count - 1) * MerlonSpacing;
        float outerFace = WallThickness * 0.5f - MerlonSize * 0.5f;
        for (int index = 0; index < count; index++)
        {
            float x = -span * 0.5f + index * MerlonSpacing;
            MeshObject($"Merlon{index}", crown.transform, merlon, stone, new Vector3(x, WallHeight, outerFace));
        }
    }

    private static void BuildGate(Transform walls, Palette palette, float lineZ)
    {
        GameObject gate = Child("Gate", walls);
        gate.transform.localPosition = new Vector3(0f, 0f, -lineZ);

        Mesh towerMesh = Keep(TerrainMeshes.Box("GateTower", new Vector3(GateTowerSize, GateTowerHeight, GateTowerSize), StoneMetersPerTile));
        Mesh lintelMesh = Keep(TerrainMeshes.Box("GateLintel", new Vector3(GateWidth + GateTowerSize, LintelHeight, WallThickness), StoneMetersPerTile));
        Mesh doorMesh = Keep(TerrainMeshes.Box("GateDoor", new Vector3(GateWidth * 0.5f - 0.05f, WallHeight - 0.2f, GateDoorThickness), 1f));
        Mesh capMesh = Keep(TerrainMeshes.Box("GateTowerCap", new Vector3(GateTowerSize + 0.4f, TowerCapHeight, GateTowerSize + 0.4f), StoneMetersPerTile));

        float towerX = GateWidth * 0.5f + GateTowerSize * 0.5f;
        foreach ((string name, float x) in new[] { ("East", towerX), ("West", -towerX) })
        {
            GameObject tower = Child($"GateTower{name}", gate.transform);
            tower.transform.localPosition = new Vector3(x, 0f, 0f);
            MeshObject("Shaft", tower.transform, towerMesh, palette.Stone, Vector3.zero);
            MeshObject("Cap", tower.transform, capMesh, palette.Stone, new Vector3(0f, GateTowerHeight, 0f));
        }
        MeshObject("Lintel", gate.transform, lintelMesh, palette.Stone, new Vector3(0f, WallHeight, 0f));
        float doorX = GateWidth * 0.25f;
        MeshObject("DoorEast", gate.transform, doorMesh, palette.Wood, new Vector3(doorX, 0.1f, 0f));
        MeshObject("DoorWest", gate.transform, doorMesh, palette.Wood, new Vector3(-doorX, 0.1f, 0f));
    }

    private static void BuildDecor(Transform parent, Palette palette, Vector2 courtyard)
    {
        GameObject decor = Child("Decor", parent);
        GameObject trees = Child("Trees", decor.transform);
        GameObject rocks = Child("Rocks", decor.transform);
        GameObject bushes = Child("Bushes", decor.transform);

        GameObject treePrefab = EnsureTreePrefab(palette);
        GameObject rockPrefab = EnsureSpherePrefab("Rock", palette.Rock, new Vector3(1.4f, 0.7f, 1.1f));
        GameObject bushPrefab = EnsureSpherePrefab("Bush", palette.Bush, new Vector3(1.1f, 0.7f, 1.1f));

        float keepOutX = courtyard.x * 0.5f + WallSetback + WallThickness + DecorMargin;
        float keepOutZ = courtyard.y * 0.5f + WallSetback + WallThickness + DecorMargin;
        System.Random random = new System.Random(Seed);
        List<Vector2> placed = new List<Vector2>();

        Scatter(random, placed, TreeCount, TreeSpacing, keepOutX, keepOutZ, point =>
            Place(treePrefab, trees.transform, point, random, 0.8f, 1.3f));
        Scatter(random, placed, RockCount, 2f, keepOutX - DecorMargin * 0.5f, keepOutZ - DecorMargin * 0.5f, point =>
            Place(rockPrefab, rocks.transform, point, random, 0.6f, 1.6f));
        Scatter(random, placed, BushCount, 1.5f, keepOutX - DecorMargin * 0.5f, keepOutZ - DecorMargin * 0.5f, point =>
            Place(bushPrefab, bushes.transform, point, random, 0.7f, 1.3f));
    }

    private static void Scatter(System.Random random, List<Vector2> placed, int count, float spacing, float keepOutX, float keepOutZ, Action<Vector2> place)
    {
        int attempts = 0;
        int done = 0;
        while (done < count && attempts < count * 60)
        {
            attempts++;
            Vector2 point = new Vector2(Range(random, -DecorExtent, DecorExtent), Range(random, -DecorExtent, DecorExtent));
            if (Mathf.Abs(point.x) < keepOutX && Mathf.Abs(point.y) < keepOutZ) continue;
            if (point.y < 0f && Mathf.Abs(point.x) < RoadWidth * 0.5f + RoadClearance) continue;
            bool crowded = false;
            foreach (Vector2 other in placed)
            {
                if ((other - point).sqrMagnitude >= spacing * spacing) continue;
                crowded = true;
                break;
            }
            if (crowded) continue;
            placed.Add(point);
            place(point);
            done++;
        }
    }

    private static void Place(GameObject prefab, Transform parent, Vector2 point, System.Random random, float minScale, float maxScale)
    {
        GameObject instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab, parent);
        instance.transform.localPosition = new Vector3(point.x, 0f, point.y);
        instance.transform.localRotation = Quaternion.Euler(0f, Range(random, 0f, 360f), 0f);
        instance.transform.localScale = Vector3.one * Range(random, minScale, maxScale);
    }

    private static float Range(System.Random random, float min, float max) => min + (float)random.NextDouble() * (max - min);

    private static GameObject EnsureTreePrefab(Palette palette)
    {
        Mesh trunk = Keep(TerrainMeshes.Cylinder("TreeTrunk", 0.22f, 1.4f, 10, 1f));
        Mesh canopyLow = Keep(TerrainMeshes.Cone("TreeCanopyLow", 1.7f, 2.6f, 12));
        Mesh canopyHigh = Keep(TerrainMeshes.Cone("TreeCanopyHigh", 1.2f, 2.2f, 12));
        GameObject tree = new GameObject("Tree");
        try
        {
            MeshObject("Trunk", tree.transform, trunk, palette.Trunk, Vector3.zero);
            MeshObject("CanopyLow", tree.transform, canopyLow, palette.Canopy, new Vector3(0f, 1.1f, 0f));
            MeshObject("CanopyHigh", tree.transform, canopyHigh, palette.Canopy, new Vector3(0f, 2.6f, 0f));
            return PrefabUtility.SaveAsPrefabAsset(tree, $"{PrefabFolder}/Tree.prefab");
        }
        finally
        {
            Object.DestroyImmediate(tree);
        }
    }

    private static GameObject EnsureSpherePrefab(string name, Material material, Vector3 scale)
    {
        GameObject root = new GameObject(name);
        try
        {
            GameObject body = Primitive(PrimitiveType.Sphere, "Body", root.transform, material);
            body.transform.localPosition = new Vector3(0f, scale.y * 0.35f, 0f);
            body.transform.localScale = scale;
            return PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabFolder}/{name}.prefab");
        }
        finally
        {
            Object.DestroyImmediate(root);
        }
    }

    private static Mesh Keep(Mesh mesh) => TerrainMeshes.Save(mesh, MeshFolder);

    private static GameObject Child(string name, Transform parent)
    {
        GameObject child = new GameObject(name);
        child.transform.SetParent(parent, false);
        return child;
    }

    private static GameObject MeshObject(string name, Transform parent, Mesh mesh, Material material, Vector3 localPosition)
    {
        GameObject created = Child(name, parent);
        created.transform.localPosition = localPosition;
        created.AddComponent<MeshFilter>().sharedMesh = mesh;
        created.AddComponent<MeshRenderer>().sharedMaterial = material;
        return created;
    }

    private static GameObject Primitive(PrimitiveType type, string name, Transform parent, Material material)
    {
        GameObject created = GameObject.CreatePrimitive(type);
        created.name = name;
        created.transform.SetParent(parent, false);
        Collider collider = created.GetComponent<Collider>();
        if (collider != null) Object.DestroyImmediate(collider);
        created.GetComponent<MeshRenderer>().sharedMaterial = material;
        return created;
    }

    private static void MarkStatic(GameObject root)
    {
        GameObjectUtility.SetStaticEditorFlags(root, StaticFlags);
        foreach (Transform child in root.GetComponentsInChildren<Transform>(true))
            GameObjectUtility.SetStaticEditorFlags(child.gameObject, StaticFlags);
    }

    private static void EnsureFolder(string folder)
    {
        if (AssetDatabase.IsValidFolder(folder)) return;
        string parent = Path.GetDirectoryName(folder)?.Replace('\\', '/');
        if (!string.IsNullOrEmpty(parent)) EnsureFolder(parent);
        AssetDatabase.CreateFolder(parent, Path.GetFileName(folder));
    }
}
