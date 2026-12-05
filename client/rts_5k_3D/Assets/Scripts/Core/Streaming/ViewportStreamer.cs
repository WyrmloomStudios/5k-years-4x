using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

public abstract class ViewportStreamer<TData, TMarker> : MonoBehaviour
    where TData : class
    where TMarker : Component
{
    [Header("Viewport")]
    [Tooltip("Half-extent of the rect fetched from the server, in tiles. Server caps viewports at 100 wide, so keep this <= 50.")]
    [SerializeField] protected int fetchHalfExtent = 50;
    [Tooltip("Half-extent of what the camera actually shows, in tiles. Must be less than fetchHalfExtent — the difference is the pan buffer, where panning costs no refetch.")]
    [SerializeField] protected int visibleHalfExtent = 35;
    [Tooltip("Hard refetch cadence even when the camera stays inside the buffer (seconds). Catches entities whose socket push this client missed.")]
    [SerializeField] protected float refetchIntervalSeconds = 30f;
    [Tooltip("Camera must be stationary this long before a refetch fires, so fast panning does not spam requests.")]
    [SerializeField] protected float panSettleSeconds = 1f;
    [Tooltip("Camera whose RIG XZ drives the fetch center. Falls back to Camera.main.")]
    [SerializeField] private Camera viewportCamera;

    private readonly Dictionary<string, TMarker> spawnedMarkers = new();
    private readonly Dictionary<string, Vector2Int> spawnedCoords = new();
    private int fetchedMinX, fetchedMinY, fetchedMaxX, fetchedMaxY;
    private bool hasFetchedOnce;
    private float lastFetchTime;
    private bool fetching;
    private Vector2Int lastCameraCoord;
    private float lastCameraMoveTime;

    protected abstract Task<TData[]> FetchInBounds(int minX, int minY, int maxX, int maxY);
    protected abstract string IdOf(TData data);
    protected abstract Vector2Int CoordOf(TData data);
    protected abstract void SpawnMarker(TData data);
    protected abstract void UpdateMarker(TMarker marker, TData data);
    protected virtual void OnStreamerStart() { }
    protected virtual bool IsPinned(string id, TMarker marker) => false;
    protected virtual void OnMarkerDespawned(string id, TMarker marker) { }
    protected virtual void OnViewportApplied(int minX, int minY, int maxX, int maxY) { }

    private async void Start()
    {
        OnStreamerStart();
        await FetchViewportAtCurrentCamera();
    }

    private void Update()
    {
        if (fetching) return;
        if (WorldMapManager.Instance == null) return;

        Vector2Int cameraCenter = GetCameraCenterCoord();

        if (cameraCenter != lastCameraCoord)
        {
            lastCameraCoord = cameraCenter;
            lastCameraMoveTime = Time.time;
            return;
        }
        if (Time.time - lastCameraMoveTime < panSettleSeconds) return;

        bool outsideFetchedRect = !hasFetchedOnce
            || cameraCenter.x - visibleHalfExtent < fetchedMinX
            || cameraCenter.y - visibleHalfExtent < fetchedMinY
            || cameraCenter.x + visibleHalfExtent > fetchedMaxX
            || cameraCenter.y + visibleHalfExtent > fetchedMaxY;
        bool stale = hasFetchedOnce && Time.time - lastFetchTime >= refetchIntervalSeconds;

        if (outsideFetchedRect || stale)
            _ = FetchViewportAtCurrentCamera();
    }

    protected async Task FetchViewportAtCurrentCamera()
    {
        if (fetching) return;
        if (WorldMapManager.Instance == null) return;

        fetching = true;
        Vector2Int cameraCenter = GetCameraCenterCoord();
        int minX = cameraCenter.x - fetchHalfExtent;
        int minY = cameraCenter.y - fetchHalfExtent;
        int maxX = cameraCenter.x + fetchHalfExtent;
        int maxY = cameraCenter.y + fetchHalfExtent;
        TData[] rows = null;
        try
        {
            rows = await FetchInBounds(minX, minY, maxX, maxY);
        }
        catch (System.Exception exception)
        {
            Debug.LogError($"[{GetType().Name}] Viewport fetch failed for rect ({minX},{minY})-({maxX},{maxY}): {exception.Message}");
        }
        finally
        {
            fetchedMinX = minX;
            fetchedMinY = minY;
            fetchedMaxX = maxX;
            fetchedMaxY = maxY;
            hasFetchedOnce = true;
            lastFetchTime = Time.time;
            fetching = false;
        }

        if (rows == null) return;

        try
        {
            ApplyViewportSnapshot(rows, minX, minY, maxX, maxY);
        }
        catch (System.Exception exception)
        {
            Debug.LogError($"[{GetType().Name}] Applying viewport snapshot failed:");
            Debug.LogException(exception);
        }
    }

    private void ApplyViewportSnapshot(TData[] rows, int minX, int minY, int maxX, int maxY)
    {
        if (rows == null) return;

        foreach (TData data in rows)
        {
            if (data == null) continue;

            string id = IdOf(data);
            if (string.IsNullOrEmpty(id)) continue;

            if (spawnedMarkers.TryGetValue(id, out TMarker existing) && existing != null)
            {
                spawnedCoords[id] = CoordOf(data);
                UpdateMarker(existing, data);
                continue;
            }
            SpawnMarker(data);
        }

        List<string> toDespawn = new List<string>();
        foreach (KeyValuePair<string, TMarker> entry in spawnedMarkers)
        {
            TMarker marker = entry.Value;
            if (marker == null) { toDespawn.Add(entry.Key); continue; }
            if (IsPinned(entry.Key, marker)) continue;

            if (IsOutsideRect(entry.Key, minX, minY, maxX, maxY)) toDespawn.Add(entry.Key);
        }
        foreach (string id in toDespawn) Despawn(id);

        OnViewportApplied(minX, minY, maxX, maxY);
    }

    private bool IsOutsideRect(string id, int minX, int minY, int maxX, int maxY)
    {
        if (!spawnedCoords.TryGetValue(id, out Vector2Int coord)) return false;

        return coord.x < minX || coord.x > maxX || coord.y < minY || coord.y > maxY;
    }

    protected void RegisterMarker(string id, TMarker marker, Vector2Int coord)
    {
        if (string.IsNullOrEmpty(id) || marker == null) return;

        spawnedMarkers[id] = marker;
        spawnedCoords[id] = coord;
    }

    protected bool TryGetMarker(string id, out TMarker marker)
    {
        if (!string.IsNullOrEmpty(id) && spawnedMarkers.TryGetValue(id, out marker) && marker != null)
            return true;

        marker = null;
        return false;
    }

    protected bool IsSpawned(string id) => !string.IsNullOrEmpty(id) && spawnedMarkers.ContainsKey(id);

    protected IEnumerable<TMarker> SpawnedMarkerValues => spawnedMarkers.Values;

    public virtual void Despawn(string id)
    {
        if (string.IsNullOrEmpty(id)) return;
        if (!spawnedMarkers.TryGetValue(id, out TMarker marker)) return;

        spawnedMarkers.Remove(id);
        spawnedCoords.Remove(id);
        OnMarkerDespawned(id, marker);
        if (marker != null) Destroy(marker.gameObject);
    }

    public bool IsInsideFetchedRect(int x, int y)
    {
        if (!hasFetchedOnce) return false;

        return x >= fetchedMinX && x <= fetchedMaxX
            && y >= fetchedMinY && y <= fetchedMaxY;
    }

    protected Vector2Int GetCameraCenterCoord()
    {
        if (viewportCamera == null) viewportCamera = Camera.main;

        Vector3 rigPosition = (viewportCamera != null && viewportCamera.transform.parent != null)
            ? viewportCamera.transform.parent.position
            : (viewportCamera != null ? viewportCamera.transform.position : Vector3.zero);
        return WorldMapManager.Instance.WorldPosToCoord(rigPosition);
    }
}
