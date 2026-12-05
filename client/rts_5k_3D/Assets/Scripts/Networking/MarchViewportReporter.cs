using UnityEngine;

public class MarchViewportReporter : MonoBehaviour, IChunkLoader
{
    [Tooltip("Streaming config. Falls back to MapStreamer.Instance.Config if left empty.")]
    [SerializeField] private WorldMapConfig config;

    [Tooltip("Extra map units around the streaming window so marches just off-screen are already known when they enter view.")]
    [SerializeField] private float marginMapUnits = 6f;

    private void Start()
    {
        if (config == null && MapStreamer.Instance != null)
            config = MapStreamer.Instance.Config;
        MapStreamer.Instance?.Register(this);
    }

    private void OnDestroy()
    {
        MapStreamer.Instance?.Unregister(this);
    }

    public void UpdateForCamera(Vector2 centerXZ)
    {
        if (config == null) return;
        WorldMapManager worldMap = WorldMapManager.Instance;
        ColyseusManager colyseus = ColyseusManager.Instance;
        if (worldMap == null || colyseus == null) return;

        float halfExtent = config.chunkSize * (config.viewRadiusChunks + 0.5f);
        Vector2 minCorner = worldMap.WorldPosToCoordFloat(new Vector3(centerXZ.x - halfExtent, 0f, centerXZ.y - halfExtent));
        Vector2 maxCorner = worldMap.WorldPosToCoordFloat(new Vector3(centerXZ.x + halfExtent, 0f, centerXZ.y + halfExtent));

        colyseus.Send("viewport", new
        {
            minX = Mathf.Min(minCorner.x, maxCorner.x) - marginMapUnits,
            minY = Mathf.Min(minCorner.y, maxCorner.y) - marginMapUnits,
            maxX = Mathf.Max(minCorner.x, maxCorner.x) + marginMapUnits,
            maxY = Mathf.Max(minCorner.y, maxCorner.y) + marginMapUnits,
        });
    }
}
