using System.Collections.Generic;
using UnityEngine;

public class MapStreamer : MonoBehaviour
{
    public static MapStreamer Instance { get; private set; }

    [Header("Config")]
    [SerializeField] private WorldMapConfig config;
    [Tooltip("Camera whose RIG XZ drives the load center. Falls back to Camera.main. The rig (parent) is used, not the tilted camera, so the loaded bubble stays centered on the player's focus.")]
    [SerializeField] private Camera streamCamera;

    public WorldMapConfig Config => config;

    private readonly List<IChunkLoader> loaders = new();
    private Vector2Int lastChunkCoord;
    private float lastMoveTime;
    private bool armed;
    private bool ready;

    private void Awake()
    {
        if (Instance != null && Instance != this) { Destroy(this); return; }
        Instance = this;
    }

    private void Start()
    {
        if (streamCamera == null) streamCamera = Camera.main;
        if (config == null)
        {
            Debug.LogError("[MapStreamer] No WorldMapConfig assigned — streaming disabled.");
            return;
        }

        var center = GetCenterXZ();
        lastChunkCoord = config.WorldToChunk(center);
        Tick(center);
        ready = true;
    }

    public void Register(IChunkLoader loader)
    {
        if (loader == null || loaders.Contains(loader)) return;
        loaders.Add(loader);
        if (ready) loader.UpdateForCamera(GetCenterXZ());
    }

    public void Unregister(IChunkLoader loader) => loaders.Remove(loader);

    private void Update()
    {
        if (config == null) return;
        if (streamCamera == null) { streamCamera = Camera.main; if (streamCamera == null) return; }

        var center = GetCenterXZ();
        var coord = config.WorldToChunk(center);

        if (coord != lastChunkCoord)
        {
            lastChunkCoord = coord;
            lastMoveTime = Time.time;
            armed = true;
            return;
        }

        if (!armed) return;
        if (Time.time - lastMoveTime < config.panSettleSeconds) return;

        Tick(center);
        armed = false;
    }

    private void Tick(Vector2 centerXZ)
    {
        for (int i = 0; i < loaders.Count; i++)
            loaders[i]?.UpdateForCamera(centerXZ);
    }

    private Vector2 GetCenterXZ()
    {
        var t = streamCamera.transform.parent != null
            ? streamCamera.transform.parent
            : streamCamera.transform;
        return new Vector2(t.position.x, t.position.z);
    }
}
