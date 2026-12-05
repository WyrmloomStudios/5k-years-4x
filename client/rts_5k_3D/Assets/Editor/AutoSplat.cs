using UnityEngine;
using UnityEditor;

public static class AutoSplat
{
    static float noiseScale     = 18f;
    static float dirtThreshold  = 0.55f;
    static float dirtBlend      = 0.15f;
    static float warpStrength   = 0.35f;

    static float slopeStart     = 25f;
    static float slopeFull      = 45f;

    static float lowHeightMax   = 0.08f;
    static float lowHeightBlend = 0.04f;

    [MenuItem("Tools/Terrain/Auto Splat Selected Terrain")]
    static void Run()
    {
        Terrain terrain = Selection.activeGameObject
            ? Selection.activeGameObject.GetComponent<Terrain>()
            : null;

        if (terrain == null)
        {
            EditorUtility.DisplayDialog("Auto Splat",
                "Select a Terrain in the Hierarchy first.", "OK");
            return;
        }

        TerrainData data = terrain.terrainData;
        int layers = data.alphamapLayers;
        if (layers == 0)
        {
            EditorUtility.DisplayDialog("Auto Splat",
                "This terrain has no Terrain Layers. Add at least one first.", "OK");
            return;
        }

        Undo.RegisterCompleteObjectUndo(data, "Auto Splat Terrain");

        int w = data.alphamapWidth;
        int h = data.alphamapHeight;
        float[,,] maps = new float[h, w, layers];

        float ox = Random.Range(0f, 9999f);
        float oy = Random.Range(0f, 9999f);

        for (int y = 0; y < h; y++)
        {
            for (int x = 0; x < w; x++)
            {
                float nx = (float)x / (w - 1);
                float ny = (float)y / (h - 1);

                float height = data.GetInterpolatedHeight(nx, ny) / data.size.y;
                float slope  = data.GetSteepness(nx, ny);

                float grass = 1f, dirt = 0f, rock = 0f, sand = 0f;

                if (layers > 1)
                {
                    float n = WarpedNoise(ox + nx * noiseScale, oy + ny * noiseScale);
                    dirt = Mathf.InverseLerp(dirtThreshold, dirtThreshold + dirtBlend, n);
                }

                if (layers > 2)
                {
                    rock = Mathf.InverseLerp(slopeStart, slopeFull, slope);
                }

                if (layers > 3)
                {
                    sand = 1f - Mathf.InverseLerp(lowHeightMax, lowHeightMax + lowHeightBlend, height);
                    sand *= 1f - rock;
                }

                grass = Mathf.Clamp01(1f - dirt - rock - sand);

                float sum = grass + dirt + rock + sand;
                maps[y, x, 0] = grass / sum;
                if (layers > 1) maps[y, x, 1] = dirt / sum;
                if (layers > 2) maps[y, x, 2] = rock / sum;
                if (layers > 3) maps[y, x, 3] = sand / sum;

            }
        }

        data.SetAlphamaps(0, 0, maps);
        Debug.Log($"AutoSplat: painted {w}x{h} splatmap with {layers} layer(s). " +
                  "Run again for a new random pattern, or tweak values in AutoSplat.cs.");
    }

    static float WarpedNoise(float x, float y)
    {
        float warpX = Mathf.PerlinNoise(x * 0.7f + 311f, y * 0.7f + 157f);
        float warpY = Mathf.PerlinNoise(x * 0.7f + 733f, y * 0.7f + 419f);

        float wx = x + (warpX - 0.5f) * warpStrength * 10f;
        float wy = y + (warpY - 0.5f) * warpStrength * 10f;

        float n = Mathf.PerlinNoise(wx, wy) * 0.7f
                + Mathf.PerlinNoise(wx * 3.1f, wy * 3.1f) * 0.3f;
        return n;
    }
}