using System.Collections.Generic;
using UnityEditor;
using UnityEngine;

public static class TerrainMeshes
{
    private sealed class Builder
    {
        public readonly List<Vector3> Vertices = new List<Vector3>();
        public readonly List<Vector3> Normals = new List<Vector3>();
        public readonly List<Vector2> Uvs = new List<Vector2>();
        public readonly List<int> Triangles = new List<int>();

        public int Add(Vector3 position, Vector3 normal, Vector2 uv)
        {
            Vertices.Add(position);
            Normals.Add(normal);
            Uvs.Add(uv);
            return Vertices.Count - 1;
        }

        public void Quad(Vector3 centre, Vector3 right, Vector3 up, float halfWidth, float halfHeight, float metersPerTile)
        {
            Vector3 normal = Vector3.Cross(right, up).normalized;
            float tilesWide = halfWidth * 2f / metersPerTile;
            float tilesHigh = halfHeight * 2f / metersPerTile;
            int bottomLeft = Add(centre - right * halfWidth - up * halfHeight, normal, new Vector2(0f, 0f));
            int bottomRight = Add(centre + right * halfWidth - up * halfHeight, normal, new Vector2(tilesWide, 0f));
            int topRight = Add(centre + right * halfWidth + up * halfHeight, normal, new Vector2(tilesWide, tilesHigh));
            int topLeft = Add(centre - right * halfWidth + up * halfHeight, normal, new Vector2(0f, tilesHigh));
            Triangles.Add(bottomLeft); Triangles.Add(topRight); Triangles.Add(topLeft);
            Triangles.Add(bottomLeft); Triangles.Add(bottomRight); Triangles.Add(topRight);
        }

        public Mesh ToMesh(string name)
        {
            Mesh mesh = new Mesh { name = name };
            mesh.SetVertices(Vertices);
            mesh.SetNormals(Normals);
            mesh.SetUVs(0, Uvs);
            mesh.SetTriangles(Triangles, 0);
            mesh.RecalculateTangents();
            mesh.RecalculateBounds();
            return mesh;
        }
    }

    public static Mesh Box(string name, Vector3 size, float metersPerTile)
    {
        Builder builder = new Builder();
        float halfX = size.x * 0.5f;
        float halfY = size.y * 0.5f;
        float halfZ = size.z * 0.5f;
        Vector3 centre = new Vector3(0f, halfY, 0f);
        builder.Quad(centre + Vector3.forward * halfZ, Vector3.right, Vector3.up, halfX, halfY, metersPerTile);
        builder.Quad(centre + Vector3.back * halfZ, Vector3.left, Vector3.up, halfX, halfY, metersPerTile);
        builder.Quad(centre + Vector3.right * halfX, Vector3.back, Vector3.up, halfZ, halfY, metersPerTile);
        builder.Quad(centre + Vector3.left * halfX, Vector3.forward, Vector3.up, halfZ, halfY, metersPerTile);
        builder.Quad(centre + Vector3.up * halfY, Vector3.right, Vector3.back, halfX, halfZ, metersPerTile);
        builder.Quad(centre + Vector3.down * halfY, Vector3.right, Vector3.forward, halfX, halfZ, metersPerTile);
        return builder.ToMesh(name);
    }

    public static Mesh Cylinder(string name, float radius, float height, int segments, float metersPerTile)
    {
        Builder builder = new Builder();
        float circumference = 2f * Mathf.PI * radius;
        float tilesAround = circumference / metersPerTile;
        float tilesHigh = height / metersPerTile;
        for (int index = 0; index < segments; index++)
        {
            float angleA = index * 2f * Mathf.PI / segments;
            float angleB = (index + 1) * 2f * Mathf.PI / segments;
            Vector3 radialA = new Vector3(Mathf.Cos(angleA), 0f, Mathf.Sin(angleA));
            Vector3 radialB = new Vector3(Mathf.Cos(angleB), 0f, Mathf.Sin(angleB));
            float uA = tilesAround * index / segments;
            float uB = tilesAround * (index + 1) / segments;
            int bottomB = builder.Add(radialB * radius, radialB, new Vector2(uB, 0f));
            int bottomA = builder.Add(radialA * radius, radialA, new Vector2(uA, 0f));
            int topA = builder.Add(radialA * radius + Vector3.up * height, radialA, new Vector2(uA, tilesHigh));
            int topB = builder.Add(radialB * radius + Vector3.up * height, radialB, new Vector2(uB, tilesHigh));
            builder.Triangles.Add(bottomB); builder.Triangles.Add(topA); builder.Triangles.Add(topB);
            builder.Triangles.Add(bottomB); builder.Triangles.Add(bottomA); builder.Triangles.Add(topA);
        }
        Cap(builder, radius, height, segments, metersPerTile, true);
        Cap(builder, radius, 0f, segments, metersPerTile, false);
        return builder.ToMesh(name);
    }

    public static Mesh Cone(string name, float radius, float height, int segments)
    {
        Builder builder = new Builder();
        float slope = radius / Mathf.Max(height, 0.001f);
        for (int index = 0; index < segments; index++)
        {
            float angleA = index * 2f * Mathf.PI / segments;
            float angleB = (index + 1) * 2f * Mathf.PI / segments;
            Vector3 radialA = new Vector3(Mathf.Cos(angleA), 0f, Mathf.Sin(angleA));
            Vector3 radialB = new Vector3(Mathf.Cos(angleB), 0f, Mathf.Sin(angleB));
            Vector3 normalA = (radialA + Vector3.up * slope).normalized;
            Vector3 normalB = (radialB + Vector3.up * slope).normalized;
            Vector3 apexNormal = ((radialA + radialB) * 0.5f + Vector3.up * slope).normalized;
            int bottomB = builder.Add(radialB * radius, normalB, new Vector2((index + 1f) / segments, 0f));
            int bottomA = builder.Add(radialA * radius, normalA, new Vector2((float)index / segments, 0f));
            int apex = builder.Add(Vector3.up * height, apexNormal, new Vector2((index + 0.5f) / segments, 1f));
            builder.Triangles.Add(bottomB); builder.Triangles.Add(bottomA); builder.Triangles.Add(apex);
        }
        Cap(builder, radius, 0f, segments, 1f, false);
        return builder.ToMesh(name);
    }

    private static void Cap(Builder builder, float radius, float y, int segments, float metersPerTile, bool facingUp)
    {
        Vector3 normal = facingUp ? Vector3.up : Vector3.down;
        float tiles = radius * 2f / metersPerTile;
        int centre = builder.Add(new Vector3(0f, y, 0f), normal, new Vector2(tiles * 0.5f, tiles * 0.5f));
        int[] ring = new int[segments];
        for (int index = 0; index < segments; index++)
        {
            float angle = index * 2f * Mathf.PI / segments;
            Vector3 radial = new Vector3(Mathf.Cos(angle), 0f, Mathf.Sin(angle));
            ring[index] = builder.Add(radial * radius + Vector3.up * y, normal, new Vector2((radial.x + 1f) * 0.5f * tiles, (radial.z + 1f) * 0.5f * tiles));
        }
        for (int index = 0; index < segments; index++)
        {
            int next = (index + 1) % segments;
            builder.Triangles.Add(centre);
            if (facingUp) { builder.Triangles.Add(ring[next]); builder.Triangles.Add(ring[index]); }
            else { builder.Triangles.Add(ring[index]); builder.Triangles.Add(ring[next]); }
        }
    }

    public static Mesh Save(Mesh mesh, string folder)
    {
        string path = $"{folder}/{mesh.name}.asset";
        Mesh existing = AssetDatabase.LoadAssetAtPath<Mesh>(path);
        if (existing != null)
        {
            existing.Clear();
            EditorUtility.CopySerialized(mesh, existing);
            EditorUtility.SetDirty(existing);
            Object.DestroyImmediate(mesh);
            return existing;
        }
        AssetDatabase.CreateAsset(mesh, path);
        return mesh;
    }
}
