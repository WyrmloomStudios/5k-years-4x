using System.Collections.Generic;
using UnityEngine;

public class GroundChunkLoader : MonoBehaviour, IChunkLoader
{
    [Tooltip("Streaming config. Falls back to MapStreamer.Instance.Config if left empty.")]
    [SerializeField] private WorldMapConfig config;
    [Tooltip("Parent for spawned chunks (keeps the hierarchy tidy). Falls back to this transform.")]
    [SerializeField] private Transform chunkContainer;

    private readonly Dictionary<Vector2Int, GroundChunk> active = new();
    private readonly Stack<GroundChunk> idle = new();
    private readonly List<Vector2Int> toRelease = new();

    private Mesh sharedQuad;
    private bool initialized;

    private void Start()
    {
        if (config == null && MapStreamer.Instance != null) config = MapStreamer.Instance.Config;
        if (config == null)
        {
            Debug.LogError("[GroundChunkLoader] No WorldMapConfig — ground streaming disabled.");
            return;
        }
        if (config.groundMaterial == null)
            Debug.LogWarning("[GroundChunkLoader] WorldMapConfig.groundMaterial is unset — chunks render with the default material.");

        sharedQuad = BuildFlatQuad();
        initialized = true;

        MapStreamer.Instance?.Register(this);
    }

    private void OnDestroy()
    {
        if (MapStreamer.Instance != null) MapStreamer.Instance.Unregister(this);
        if (sharedQuad != null) Destroy(sharedQuad);
    }

    public void UpdateForCamera(Vector2 centerXZ)
    {
        if (!initialized) return;

        var centerChunk = config.WorldToChunk(centerXZ);
        int r = Mathf.Max(0, config.viewRadiusChunks);

        for (int dx = -r; dx <= r; dx++)
        {
            for (int dz = -r; dz <= r; dz++)
            {
                var coord = new Vector2Int(centerChunk.x + dx, centerChunk.y + dz);
                if (active.ContainsKey(coord)) continue;
                if (!config.IsChunkInsideBounds(coord)) continue;

                var chunk = Acquire();
                chunk.Activate(coord, config.ChunkCenterWorld(coord), config.chunkSize);
                active[coord] = chunk;
            }
        }

        toRelease.Clear();
        foreach (var kv in active)
        {
            var c = kv.Key;
            if (Mathf.Abs(c.x - centerChunk.x) > r || Mathf.Abs(c.y - centerChunk.y) > r)
                toRelease.Add(c);
        }
        for (int i = 0; i < toRelease.Count; i++)
        {
            var c = toRelease[i];
            active[c].Deactivate();
            idle.Push(active[c]);
            active.Remove(c);
        }
    }

    private GroundChunk Acquire()
    {
        if (idle.Count > 0) return idle.Pop();

        var parent = chunkContainer != null ? chunkContainer : transform;
        var go = new GameObject("GroundChunk", typeof(MeshFilter), typeof(MeshRenderer), typeof(GroundChunk));
        go.transform.SetParent(parent, false);
        go.GetComponent<MeshFilter>().sharedMesh = sharedQuad;
        go.GetComponent<MeshRenderer>().sharedMaterial = config.groundMaterial;
        return go.GetComponent<GroundChunk>();
    }

    private static Mesh BuildFlatQuad()
    {
        var mesh = new Mesh { name = "GroundChunkQuad" };
        mesh.vertices = new[]
        {
            new Vector3(-0.5f, 0f, -0.5f),
            new Vector3(-0.5f, 0f,  0.5f),
            new Vector3( 0.5f, 0f,  0.5f),
            new Vector3( 0.5f, 0f, -0.5f),
        };
        mesh.uv = new[]
        {
            new Vector2(0f, 0f), new Vector2(0f, 1f),
            new Vector2(1f, 1f), new Vector2(1f, 0f),
        };
        mesh.normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up };
        mesh.triangles = new[] { 0, 1, 2, 0, 2, 3 };
        mesh.RecalculateBounds();
        return mesh;
    }
}
