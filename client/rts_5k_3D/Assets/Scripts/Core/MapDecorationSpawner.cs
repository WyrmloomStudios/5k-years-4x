using UnityEngine;
using System.Collections.Generic;

public class MapDecorationSpawner : MonoBehaviour, IChunkLoader
{
    public static MapDecorationSpawner Instance { get; private set; }

    [System.Serializable]
    public class DecorationEntry
    {
        public GameObject prefab;
        [Tooltip("Relative likelihood this prefab is picked WHEN a cell spawns a decoration. Only the ratio between entries matters — weights 10/10/40/40 give the same result as 1/1/4/4. Set 0 to disable an entry.")]
        public float weight = 1f;
        [Tooltip("Smallest uniform scale multiplier rolled for this decoration.")]
        public float minScale = 0.8f;
        [Tooltip("Largest uniform scale multiplier rolled for this decoration. Set equal to minScale to disable size jitter.")]
        public float maxScale = 1.2f;
    }

    [Header("Decorations")]
    [SerializeField] private List<DecorationEntry> decorations = new();

    [Header("Spawn Settings")]
    [Tooltip("Probability that any given grid cell spawns a decoration at all. This is the overall DENSITY dial. Which decoration then appears is chosen by the per-entry weights above.")]
    [Range(0f, 1f)]
    [SerializeField] private float fillChance = 0.3f;
    [SerializeField] private float mapMinX = 0f;
    [SerializeField] private float mapMaxX = 1000f;
    [SerializeField] private float mapMinZ = 0f;
    [SerializeField] private float mapMaxZ = 1000f;
    [SerializeField] private float gridSize = 3f;
    [SerializeField] private float randomOffset = 1f;
    [SerializeField] private int seed = 42;

    [Header("Shared streaming (optional)")]
    [Tooltip("If set, chunkSize and panSettleSeconds are taken from this shared config so the decoration grid lines up EXACTLY with the ground grid (chunk (cx,cz) is the same square in both). If a MapStreamer is also present in the scene, it drives streaming and this component's own pan loop is disabled — one settle for ground + props, no drift.")]
    [SerializeField] private WorldMapConfig sharedConfig;

    [Header("Streaming")]
    [Tooltip("Side length of a streaming chunk in world units. Each chunk gets its own deterministic RNG, so panning back to a region reproduces its decorations bit-for-bit. A small multiple of gridSize works best. Overridden by sharedConfig.chunkSize when one is assigned.")]
    [SerializeField] private float chunkSize = 12f;
    [Tooltip("Half-extent of the rect we keep loaded, in world units. Chunks whose center sits in (camera ± loadHalfExtent) are alive; everything else gets despawned.")]
    [SerializeField] private float loadHalfExtent = 30f;
    [Tooltip("Camera must be stationary inside the same chunk for this long before the stream pass fires. Prevents fast pans from instantiating decorations they're about to fly past.")]
    [SerializeField] private float panSettleSeconds = 0.25f;
    [Tooltip("Camera used to compute the load center. Falls back to Camera.main. The rig's XZ is used (not the camera's), so a tilted RTS camera doesn't pull the loaded bubble forward of the player's focus.")]
    [SerializeField] private Camera streamCamera;

    [Header("Exclusion")]
    [SerializeField] private float kingdomExclusionRadius = 3f;

    [Header("Pooling")]
    [Tooltip("Instantiate the estimated peak number of each decoration up front (during the load screen) so panning never triggers a runtime Instantiate spike.")]
    [SerializeField] private bool prewarmPool = true;
    [Tooltip("Multiplier on the estimated peak instance count per prefab. >1 leaves headroom so the pool never runs dry and falls back to Instantiate mid-game.")]
    [SerializeField] private float prewarmHeadroom = 1.3f;
    [Tooltip("Optional parent for pooled objects. Each prefab gets its own child container under this, keeping the hierarchy tidy. Falls back to this spawner's transform if unset.")]
    [SerializeField] private Transform poolContainer;

    private struct ExclusionZone
    {
        public Vector2 center;
        public float boundingRadius;
        public bool isBox;
        public Vector2 halfExtents;
        public float cos, sin;

        public bool Contains(Vector2 p)
        {
            var d = p - center;
            if (!isBox)
                return d.sqrMagnitude < boundingRadius * boundingRadius;

            float lx = d.x * cos - d.y * sin;
            float ly = d.x * sin + d.y * cos;
            return Mathf.Abs(lx) <= halfExtents.x && Mathf.Abs(ly) <= halfExtents.y;
        }
    }

    private readonly Dictionary<Vector2Int, List<ExclusionZone>> exclusionBuckets = new();

    private struct Placed
    {
        public GameObject instance;
        public GameObject prefab;
    }

    private readonly Dictionary<Vector2Int, List<Placed>> loaded = new();

    private class Pool
    {
        public Transform container;
        public readonly Stack<GameObject> idle = new();
    }

    private readonly Dictionary<GameObject, Pool> pools = new();
    private Vector2Int lastChunkCoord;
    private float lastCameraMoveTime;
    private bool streamArmed;
    private bool initialStreamDone;

    private bool streamerDriven;

    private float totalWeight;

    private const int CHUNK_SEED_PX = 73856093;
    private const int CHUNK_SEED_PZ = 19349663;

    private void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;

        if (sharedConfig != null)
        {
            chunkSize = sharedConfig.chunkSize;
            panSettleSeconds = sharedConfig.panSettleSeconds;
        }

        totalWeight = 0f;
        foreach (var entry in decorations)
        {
            if (entry.prefab != null && entry.weight > 0f)
                totalWeight += entry.weight;
        }
    }

    private void Start()
    {
        Prewarm();

        if (MapStreamer.Instance != null)
        {
            streamerDriven = true;
            if (streamCamera == null) streamCamera = Camera.main;
            initialStreamDone = true;
            MapStreamer.Instance.Register(this);
        }
        else
        {
            Invoke(nameof(InitialStream), 0.5f);
        }
    }

    public void UpdateForCamera(Vector2 centerXZ)
    {
        initialStreamDone = true;
        lastChunkCoord = WorldToChunk(centerXZ);
        StreamChunks(centerXZ);
    }

    private void Prewarm()
    {
        if (!prewarmPool || totalWeight <= 0f) return;

        int cellsPerSide = Mathf.CeilToInt((loadHalfExtent * 2f) / gridSize);
        int cellCount = cellsPerSide * cellsPerSide;

        foreach (var entry in decorations)
        {
            if (entry.prefab == null || entry.weight <= 0f) continue;

            float share = entry.weight / totalWeight;
            int count = Mathf.CeilToInt(cellCount * fillChance * share * prewarmHeadroom);

            var p = GetOrCreatePool(entry.prefab);
            for (int i = 0; i < count; i++)
            {
                var go = Instantiate(entry.prefab, p.container);
                Release(entry.prefab, go);
            }
        }
    }

    public void RegisterKingdomPosition(Vector2 pos)
    {
        RegisterExclusion(pos, kingdomExclusionRadius);
    }

    public void RegisterExclusion(Vector2 pos, float radius)
    {
        if (radius <= 0f) return;
        AddZone(new ExclusionZone { center = pos, boundingRadius = radius, isBox = false });
    }

    public void RegisterExclusionBox(Vector2 center, Vector2 halfExtents, float rotationDeg)
    {
        if (halfExtents.x <= 0f || halfExtents.y <= 0f) return;

        float rad = rotationDeg * Mathf.Deg2Rad;
        AddZone(new ExclusionZone
        {
            center = center,
            boundingRadius = halfExtents.magnitude,
            isBox = true,
            halfExtents = halfExtents,
            cos = Mathf.Cos(rad),
            sin = Mathf.Sin(rad),
        });
    }

    private void AddZone(ExclusionZone zone)
    {
        float r = zone.boundingRadius;
        int minCx = Mathf.FloorToInt((zone.center.x - r) / chunkSize);
        int maxCx = Mathf.FloorToInt((zone.center.x + r) / chunkSize);
        int minCz = Mathf.FloorToInt((zone.center.y - r) / chunkSize);
        int maxCz = Mathf.FloorToInt((zone.center.y + r) / chunkSize);

        for (int cx = minCx; cx <= maxCx; cx++)
        {
            for (int cz = minCz; cz <= maxCz; cz++)
            {
                var key = new Vector2Int(cx, cz);
                if (!exclusionBuckets.TryGetValue(key, out var list))
                {
                    list = new List<ExclusionZone>();
                    exclusionBuckets[key] = list;
                }
                list.Add(zone);
            }
        }

        if (!initialStreamDone) return;
        InvalidateChunksAround(zone.center, r);
    }

    private void InvalidateChunksAround(Vector2 worldXZ, float radius)
    {
        int minCx = Mathf.FloorToInt((worldXZ.x - radius) / chunkSize);
        int maxCx = Mathf.FloorToInt((worldXZ.x + radius) / chunkSize);
        int minCz = Mathf.FloorToInt((worldXZ.y - radius) / chunkSize);
        int maxCz = Mathf.FloorToInt((worldXZ.y + radius) / chunkSize);

        bool anyUnloaded = false;
        for (int cx = minCx; cx <= maxCx; cx++)
        {
            for (int cz = minCz; cz <= maxCz; cz++)
            {
                var key = new Vector2Int(cx, cz);
                if (!loaded.ContainsKey(key)) continue;
                UnloadChunk(key);
                anyUnloaded = true;
            }
        }

        if (anyUnloaded && streamCamera != null)
            StreamChunks(GetCullCenterXZ());
    }

    private void InitialStream()
    {
        if (streamCamera == null) streamCamera = Camera.main;
        var center = GetCullCenterXZ();
        lastChunkCoord = WorldToChunk(center);
        StreamChunks(center);
        initialStreamDone = true;
    }

    private void Update()
    {
        if (streamerDriven) return;
        if (!initialStreamDone) return;
        if (streamCamera == null) streamCamera = Camera.main;
        if (streamCamera == null) return;

        var center = GetCullCenterXZ();
        var coord = WorldToChunk(center);

        if (coord != lastChunkCoord)
        {
            lastChunkCoord = coord;
            lastCameraMoveTime = Time.time;
            streamArmed = true;
            return;
        }
        if (!streamArmed) return;
        if (Time.time - lastCameraMoveTime < panSettleSeconds) return;

        StreamChunks(center);
        streamArmed = false;
    }

    private Vector2 GetCullCenterXZ()
    {
        var rigT = streamCamera.transform.parent != null
            ? streamCamera.transform.parent
            : streamCamera.transform;
        return new Vector2(rigT.position.x, rigT.position.z);
    }

    private Vector2Int WorldToChunk(Vector2 worldXZ)
    {
        return new Vector2Int(
            Mathf.FloorToInt(worldXZ.x / chunkSize),
            Mathf.FloorToInt(worldXZ.y / chunkSize));
    }

    private void StreamChunks(Vector2 center)
    {
        int minCx = Mathf.FloorToInt((center.x - loadHalfExtent) / chunkSize);
        int maxCx = Mathf.FloorToInt((center.x + loadHalfExtent) / chunkSize);
        int minCz = Mathf.FloorToInt((center.y - loadHalfExtent) / chunkSize);
        int maxCz = Mathf.FloorToInt((center.y + loadHalfExtent) / chunkSize);

        for (int cx = minCx; cx <= maxCx; cx++)
        {
            for (int cz = minCz; cz <= maxCz; cz++)
            {
                if (!IsChunkInsideMap(cx, cz)) continue;
                var key = new Vector2Int(cx, cz);
                if (loaded.ContainsKey(key)) continue;
                loaded[key] = SpawnChunk(cx, cz);
            }
        }

        var toUnload = new List<Vector2Int>();
        foreach (var key in loaded.Keys)
        {
            if (key.x < minCx || key.x > maxCx ||
                key.y < minCz || key.y > maxCz)
            {
                toUnload.Add(key);
            }
        }
        foreach (var key in toUnload) UnloadChunk(key);
    }

    private bool IsChunkInsideMap(int cx, int cz)
    {
        float chunkMinX = cx * chunkSize;
        float chunkMaxX = chunkMinX + chunkSize;
        float chunkMinZ = cz * chunkSize;
        float chunkMaxZ = chunkMinZ + chunkSize;
        return chunkMaxX > mapMinX && chunkMinX < mapMaxX
            && chunkMaxZ > mapMinZ && chunkMinZ < mapMaxZ;
    }

    private List<Placed> SpawnChunk(int cx, int cz)
    {
        int chunkSeed = seed ^ (cx * CHUNK_SEED_PX) ^ (cz * CHUNK_SEED_PZ);
        var rng = new System.Random(chunkSeed);

        var spawned = new List<Placed>();

        float chunkMinX = Mathf.Max(mapMinX, cx * chunkSize);
        float chunkMaxX = Mathf.Min(mapMaxX, (cx + 1) * chunkSize);
        float chunkMinZ = Mathf.Max(mapMinZ, cz * chunkSize);
        float chunkMaxZ = Mathf.Min(mapMaxZ, (cz + 1) * chunkSize);

        for (float x = chunkMinX; x < chunkMaxX; x += gridSize)
        {
            for (float z = chunkMinZ; z < chunkMaxZ; z += gridSize)
            {
                float rx = x + (float)(rng.NextDouble() * randomOffset * 2 - randomOffset);
                float rz = z + (float)(rng.NextDouble() * randomOffset * 2 - randomOffset);
                var pos = new Vector2(rx, rz);

                if (IsExcluded(pos)) continue;

                if (rng.NextDouble() > fillChance) continue;

                var entry = PickWeighted(rng);
                if (entry == null) continue;

                float scale = Mathf.Lerp(
                    entry.minScale,
                    entry.maxScale,
                    (float)rng.NextDouble());

                var groundPos = WorldMapManager.Instance != null
                    ? WorldMapManager.Instance.ProjectToGround(rx, rz)
                    : new Vector3(rx, 0f, rz);

                var go = Acquire(
                    entry.prefab,
                    groundPos,
                    entry.prefab.transform.rotation,
                    scale);

                spawned.Add(new Placed { instance = go, prefab = entry.prefab });
            }
        }

        return spawned;
    }

    private DecorationEntry PickWeighted(System.Random rng)
    {
        if (totalWeight <= 0f) return null;

        double r = rng.NextDouble() * totalWeight;
        foreach (var entry in decorations)
        {
            if (entry.prefab == null || entry.weight <= 0f) continue;
            r -= entry.weight;
            if (r < 0) return entry;
        }
        return null;
    }

    private void UnloadChunk(Vector2Int key)
    {
        if (!loaded.TryGetValue(key, out var placedList)) return;
        foreach (var placed in placedList)
        {
            if (placed.instance != null) Release(placed.prefab, placed.instance);
        }
        loaded.Remove(key);
    }

    private Pool GetOrCreatePool(GameObject prefab)
    {
        if (pools.TryGetValue(prefab, out var p)) return p;

        var parent = poolContainer != null ? poolContainer : transform;
        var containerGO = new GameObject($"{prefab.name} Pool");
        containerGO.transform.SetParent(parent, false);

        p = new Pool { container = containerGO.transform };
        pools[prefab] = p;
        return p;
    }

    private GameObject Acquire(GameObject prefab, Vector3 pos, Quaternion rot, float scale)
    {
        var p = GetOrCreatePool(prefab);
        GameObject go;
        if (p.idle.Count > 0)
        {
            go = p.idle.Pop();
            var t = go.transform;
            t.SetPositionAndRotation(pos, rot);
            t.localScale = Vector3.one * scale;
            go.SetActive(true);
        }
        else
        {
            go = Instantiate(prefab, pos, rot, p.container);
            go.transform.localScale = Vector3.one * scale;
        }
        return go;
    }

    private void Release(GameObject prefab, GameObject go)
    {
        go.SetActive(false);
        GetOrCreatePool(prefab).idle.Push(go);
    }

    private bool IsExcluded(Vector2 pos)
    {
        var key = WorldToChunk(pos);
        if (!exclusionBuckets.TryGetValue(key, out var zones)) return false;

        foreach (var zone in zones)
        {
            if (zone.Contains(pos)) return true;
        }
        return false;
    }
}
