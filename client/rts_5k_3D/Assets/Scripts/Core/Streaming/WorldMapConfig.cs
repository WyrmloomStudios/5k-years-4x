using UnityEngine;

[CreateAssetMenu(menuName = "World Map/World Map Config", fileName = "WorldMapConfig")]
public class WorldMapConfig : ScriptableObject
{
    [Header("Grid")]
    [Tooltip("Side length of one streaming chunk in world units. MUST match MapDecorationSpawner.chunkSize so the two grids line up.")]
    public float chunkSize = 12f;

    [Tooltip("How many chunks out from the camera's chunk stay loaded (Chebyshev radius). The live window is a (2r+1)^2 square. Size this to cover the camera's max zoom-out plus a small buffer.")]
    public int viewRadiusChunks = 3;

    [Header("Ground")]
    [Tooltip("Flat-world Y plane everything sits on. Keep in sync with WorldMapManager.GroundY.")]
    public float groundY = 0f;

    [Tooltip("Material applied to every ground chunk (the GroundVariety anti-tile material — samples in world space, so chunk UVs don't matter).")]
    public Material groundMaterial;

    [Header("Streaming cadence")]
    [Tooltip("Camera must sit still inside one chunk for this long before a stream pass fires. Stops fast pans from loading chunks they're about to fly past.")]
    public float panSettleSeconds = 0.25f;

    [Header("Bounds (optional)")]
    [Tooltip("If true, chunks outside [boundsMin, boundsMax] (world XZ) are never spawned. Leave off for an unbounded continuous map.")]
    public bool useBounds = false;
    public Vector2 boundsMin = new Vector2(-50f, -50f);
    public Vector2 boundsMax = new Vector2(50f, 50f);

    public Vector2Int WorldToChunk(Vector2 worldXZ) => new Vector2Int(
        Mathf.FloorToInt(worldXZ.x / chunkSize),
        Mathf.FloorToInt(worldXZ.y / chunkSize));

    public Vector3 ChunkCenterWorld(Vector2Int coord) => new Vector3(
        (coord.x + 0.5f) * chunkSize,
        groundY,
        (coord.y + 0.5f) * chunkSize);

    public bool IsChunkInsideBounds(Vector2Int c)
    {
        if (!useBounds) return true;
        float minX = c.x * chunkSize, maxX = minX + chunkSize;
        float minZ = c.y * chunkSize, maxZ = minZ + chunkSize;
        return maxX > boundsMin.x && minX < boundsMax.x
            && maxZ > boundsMin.y && minZ < boundsMax.y;
    }
}
