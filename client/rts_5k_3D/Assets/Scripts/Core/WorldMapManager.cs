using UnityEngine;
using System;
using System.Collections.Generic;
using System.Threading.Tasks;

public class WorldMapManager : ViewportStreamer<KingdomData, KingdomMarker>
{
    public static WorldMapManager Instance { get; private set; }

    [Header("References")]
    [SerializeField] private Transform kingdomLayer;
    [SerializeField] private GameObject kingdomMarkerPrefab;

    [Header("Map Scale")]
    [SerializeField] private float mapScale = 0.1f;
    [SerializeField] private Vector2 mapOffset = new Vector2(-50f, -50f);

    [Header("Ground")]
    [Tooltip("The world is visually and physically flat (no heightmaps). Everything sits on this Y " +
             "plane. The camera rig already treats the ground as Plane(up, 0), so keep this at 0 " +
             "unless the rendered chunks are deliberately offset.")]
    [SerializeField] private float groundY = 0f;

    public float GroundY => groundY;

    private readonly Dictionary<string, KingdomMarker> markersByPlayerId = new();
    private readonly Dictionary<string, string> playerIdByKingdomId = new();
    private readonly HashSet<string> decorationRegisteredKingdoms = new();
    private bool hasSnappedToOwnKingdom;

    public static event Action<KingdomMarker> OwnKingdomSpawned;
    public KingdomMarker OwnKingdomMarker { get; private set; }

    private void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
    }

    protected override async Task<KingdomData[]> FetchInBounds(int minX, int minY, int maxX, int maxY)
    {
        string endpoint = $"/kingdoms?minX={minX}&minY={minY}&maxX={maxX}&maxY={maxY}";
        KingdomsResponse response = await ApiClient.Instance.Get<KingdomsResponse>(endpoint);
        return response?.kingdoms;
    }

    protected override string IdOf(KingdomData data) => data.id;

    protected override Vector2Int CoordOf(KingdomData data) => new Vector2Int(data.mapX, data.mapY);

    protected override void UpdateMarker(KingdomMarker marker, KingdomData data)
    {
        marker.SetAllianceTag(data.allianceTag);
        marker.SetPower(data.totalPower);
        marker.SetCastleLevel(data.castleLevel);
    }

    protected override bool IsPinned(string id, KingdomMarker marker) => marker.IsOwnKingdom;

    protected override void SpawnMarker(KingdomData data)
    {
        Vector3 worldPos = CoordToWorldPos(data.mapX, data.mapY);
        GameObject kingdomObject = Instantiate(kingdomMarkerPrefab, worldPos, Quaternion.identity, kingdomLayer);
        KingdomMarker marker = kingdomObject.GetComponent<KingdomMarker>();

        bool isOwn = data.playerId == AuthManager.Instance.PlayerId;
        if (isOwn)
        {
            GameManager.Instance.OwnedKingdomPosition = worldPos;
            if (!hasSnappedToOwnKingdom)
            {
                MapCameraController.Instance.SnapCameraTo(worldPos);
                hasSnappedToOwnKingdom = true;
            }
        }
        marker.Init(data, isOwn);

        if (isOwn)
        {
            OwnKingdomMarker = marker;
            OwnKingdomSpawned?.Invoke(marker);
        }

        MarchGestureHandler gesture = kingdomObject.GetComponent<MarchGestureHandler>();
        if (gesture != null) gesture.enabled = isOwn;

        RegisterMarker(data.id, marker, CoordOf(data));
        if (!string.IsNullOrEmpty(data.playerId))
        {
            markersByPlayerId[data.playerId] = marker;
            playerIdByKingdomId[data.id] = data.playerId;
        }

        if (decorationRegisteredKingdoms.Add(data.id))
        {
            MapDecorationSpawner.Instance?.RegisterKingdomPosition(
                new Vector2(worldPos.x, worldPos.z));
        }
    }

    protected override void OnMarkerDespawned(string id, KingdomMarker marker)
    {
        if (playerIdByKingdomId.TryGetValue(id, out string playerId))
        {
            markersByPlayerId.Remove(playerId);
            playerIdByKingdomId.Remove(id);
        }
    }

    public bool TryGetKingdom(string kingdomId, out KingdomMarker marker) => TryGetMarker(kingdomId, out marker);

    public void UpdateKingdomPower(string kingdomId, long totalPower)
    {
        if (TryGetMarker(kingdomId, out KingdomMarker marker))
            marker.SetPower(totalPower);
    }

    public void UpdateKingdomAllianceTag(string playerId, string allianceTag)
    {
        if (string.IsNullOrEmpty(playerId)) return;

        if (markersByPlayerId.TryGetValue(playerId, out KingdomMarker marker) && marker != null)
            marker.SetAllianceTag(allianceTag);
    }

    public Vector3 CoordToWorldPos(int x, int y) => CoordToWorldPos((float)x, (float)y);

    public Vector3 CoordToWorldPos(float x, float y)
    {
        float worldX = x * mapScale + mapOffset.x;
        float worldZ = y * mapScale + mapOffset.y;
        return ProjectToGround(worldX, worldZ);
    }

    public Vector3 ProjectToGround(float worldX, float worldZ)
        => new Vector3(worldX, groundY, worldZ);

    public bool TryRaycastGround(Vector2 screenPos, out Vector3 hit)
    {
        var cam = Camera.main;
        if (cam == null) { hit = Vector3.zero; return false; }

        var ray = cam.ScreenPointToRay(screenPos);
        var plane = new Plane(Vector3.up, new Vector3(0f, groundY, 0f));
        if (plane.Raycast(ray, out float distance))
        {
            hit = ray.GetPoint(distance);
            return true;
        }
        hit = Vector3.zero;
        return false;
    }

    public Vector2Int WorldPosToCoord(Vector3 worldPos)
    {
        return new Vector2Int(
            Mathf.RoundToInt((worldPos.x - mapOffset.x) / mapScale),
            Mathf.RoundToInt((worldPos.z - mapOffset.y) / mapScale)
        );
    }

    public Vector2 WorldPosToCoordFloat(Vector3 worldPos)
    {
        return new Vector2(
            (worldPos.x - mapOffset.x) / mapScale,
            (worldPos.z - mapOffset.y) / mapScale
        );
    }
}
