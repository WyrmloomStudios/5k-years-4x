using Unity.AI.Navigation;
using UnityEditor;
using UnityEngine;

public static class DecorationModelInstaller
{
    private const string PrefabFolder = "Assets/Prefabs/Buildings/Models";
    private const string MeshFolder = "Assets/Models/Decorations";
    private const string ModelChildName = "Model";
    private const float PathSize = 2f;
    private const float PathThickness = 0.04f;
    private const int PathNavArea = 3;

    [MenuItem("Tools/5KYears/Build Decoration Models")]
    public static void Build()
    {
        EnsureFolder(MeshFolder);
        EnsureFolder(PrefabFolder);
        Material pathStone = KingdomTerrainInstaller.TexturedMaterial("PathStone", "Cobble", Vector2.one, 0.2f);
        Vector3 pathSize = new Vector3(PathSize, PathThickness, PathSize);
        Mesh pathMesh = TerrainMeshes.Save(TerrainMeshes.Box("PathTile", pathSize, PathSize), MeshFolder);
        SaveModelPrefab("CityPath", pathMesh, pathStone, pathSize);
        AssetDatabase.SaveAssets();
        BuildingCatalogInstaller.Generate();
        Debug.Log("[Decorations] CityPath model prefab built and mounted in the building catalog");
    }

    private static void SaveModelPrefab(string name, Mesh mesh, Material material, Vector3 size)
    {
        string path = $"{PrefabFolder}/{name}.prefab";
        GameObject root = new GameObject(name);
        try
        {
            GameObject model = new GameObject(ModelChildName);
            model.transform.SetParent(root.transform, false);
            model.AddComponent<MeshFilter>().sharedMesh = mesh;
            model.AddComponent<MeshRenderer>().sharedMaterial = material;
            BoxCollider collider = root.AddComponent<BoxCollider>();
            collider.center = new Vector3(0f, size.y * 0.5f, 0f);
            collider.size = size;
            NavMeshModifier modifier = root.AddComponent<NavMeshModifier>();
            modifier.overrideArea = true;
            modifier.area = PathNavArea;
            PrefabUtility.SaveAsPrefabAsset(root, path);
        }
        finally
        {
            Object.DestroyImmediate(root);
        }
    }

    private static void EnsureFolder(string folder)
    {
        if (AssetDatabase.IsValidFolder(folder)) return;
        int split = folder.LastIndexOf('/');
        string parent = folder.Substring(0, split);
        EnsureFolder(parent);
        AssetDatabase.CreateFolder(parent, folder.Substring(split + 1));
    }
}
