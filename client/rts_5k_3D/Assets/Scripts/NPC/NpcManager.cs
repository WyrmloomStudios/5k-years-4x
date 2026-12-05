using System.Collections;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;

public class NpcManager : ViewportStreamer<NpcData, NpcMarker>
{
    public static NpcManager Instance { get; private set; }

    [Header("References")]
    [SerializeField] private Transform npcLayer;

    [Header("Prefabs")]
    [Tooltip("Addressable used when an NPC's prefabKey is empty, fails to load, or resolves to a prefab with no NpcMarker.")]
    [SerializeField] private string defaultPrefabKey = "npcs/default_ph";

    private struct PendingSpawn
    {
        public NpcData data;
        public string prefabKey;
    }

    private readonly Dictionary<string, AsyncOperationHandle<GameObject>> prefabHandles = new();
    private readonly Dictionary<string, PendingSpawn> pendingSpawns = new();

    private void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
    }

    private void OnDestroy()
    {
        foreach (AsyncOperationHandle<GameObject> prefabHandle in prefabHandles.Values)
        {
            if (prefabHandle.IsValid()) Addressables.Release(prefabHandle);
        }
        prefabHandles.Clear();
        pendingSpawns.Clear();
    }

    protected override async Task<NpcData[]> FetchInBounds(int minX, int minY, int maxX, int maxY)
    {
        string endpoint = $"/npcs?minX={minX}&minY={minY}&maxX={maxX}&maxY={maxY}";
        NpcsResponse response = await ApiClient.Instance.Get<NpcsResponse>(endpoint);
        return response?.npcs;
    }

    protected override string IdOf(NpcData data) => data.id;

    protected override Vector2Int CoordOf(NpcData data)
        => new Vector2Int(Mathf.RoundToInt(data.mapX), Mathf.RoundToInt(data.mapY));

    protected override void UpdateMarker(NpcMarker marker, NpcData data)
        => marker.UpdateStatus(data.status, data.engagedKingdomIds);

    protected override void SpawnMarker(NpcData data)
    {
        string prefabKey = string.IsNullOrEmpty(data.prefabKey) ? defaultPrefabKey : data.prefabKey;
        RequestPrefab(prefabKey, data);
    }

    protected override void OnViewportApplied(int minX, int minY, int maxX, int maxY)
    {
        List<string> pendingToDrop = new List<string>();
        foreach (KeyValuePair<string, PendingSpawn> entry in pendingSpawns)
        {
            NpcData pendingData = entry.Value.data;
            bool outsideRect = pendingData.mapX < minX || pendingData.mapX > maxX
                            || pendingData.mapY < minY || pendingData.mapY > maxY;
            if (outsideRect) pendingToDrop.Add(entry.Key);
        }
        foreach (string npcId in pendingToDrop) pendingSpawns.Remove(npcId);
    }

    public override void Despawn(string npcId)
    {
        pendingSpawns.Remove(npcId);
        base.Despawn(npcId);
    }

    public void HandleNpcSpawned(NpcData data)
    {
        if (data == null) return;
        if (!IsInsideFetchedRect(Mathf.RoundToInt(data.mapX), Mathf.RoundToInt(data.mapY))) return;
        if (IsSpawned(data.id)) return;

        SpawnMarker(data);
    }

    public void HandleNpcStatusChanged(string npcId, string status, string[] engagedKingdomIds = null)
    {
        if (status == "defeated")
        {
            DespawnAfterDeath(npcId);
            return;
        }

        if (TryGetMarker(npcId, out NpcMarker marker))
            marker.UpdateStatus(status, engagedKingdomIds);
    }

    public void HandleNpcRemoved(string npcId) => Despawn(npcId);

    private void DespawnAfterDeath(string npcId)
    {
        float seconds = TryGetMarker(npcId, out NpcMarker marker) && marker != null ? marker.PlayDeath() : 0f;
        if (seconds <= 0f)
        {
            Despawn(npcId);
            return;
        }
        StartCoroutine(DespawnLater(npcId, seconds));
    }

    private IEnumerator DespawnLater(string npcId, float seconds)
    {
        yield return new WaitForSeconds(seconds);
        Despawn(npcId);
    }

    public bool TryGetNpc(string npcId, out NpcMarker marker) => TryGetMarker(npcId, out marker);

    public void HandleNpcTroopsChanged(string npcId, MarchTroopRow[] rows)
    {
        if (TryGetMarker(npcId, out NpcMarker marker)) marker.UpdateTroops(rows);
    }

    public void HandleNpcMoved(string npcId, float mapX, float mapY, int durationMs)
    {
        if (TryGetMarker(npcId, out NpcMarker marker))
            marker.MoveTo(mapX, mapY, durationMs / 1000f);
    }

    private void RequestPrefab(string prefabKey, NpcData data)
    {
        if (string.IsNullOrEmpty(prefabKey)) return;

        if (prefabHandles.TryGetValue(prefabKey, out AsyncOperationHandle<GameObject> existingHandle))
        {
            if (!existingHandle.IsDone)
            {
                pendingSpawns[data.id] = new PendingSpawn { data = data, prefabKey = prefabKey };
                return;
            }
            if (Succeeded(existingHandle)) InstantiateNpc(existingHandle.Result, prefabKey, data);
            else FallBackToDefault(prefabKey, data);
            return;
        }

        pendingSpawns[data.id] = new PendingSpawn { data = data, prefabKey = prefabKey };
        AsyncOperationHandle<GameObject> loadHandle = Addressables.LoadAssetAsync<GameObject>(prefabKey);
        prefabHandles[prefabKey] = loadHandle;
        loadHandle.Completed += (completedHandle) => OnPrefabLoaded(prefabKey, completedHandle);
    }

    private void OnPrefabLoaded(string prefabKey, AsyncOperationHandle<GameObject> loadHandle)
    {
        if (this == null) return;

        bool succeeded = Succeeded(loadHandle);
        if (!succeeded && prefabKey != defaultPrefabKey)
        {
            Debug.LogWarning($"[NpcManager] Addressable load failed for prefabKey '{prefabKey}' — falling back to '{defaultPrefabKey}'.");
        }

        List<NpcData> waiting = new List<NpcData>();
        foreach (PendingSpawn pending in pendingSpawns.Values)
        {
            if (pending.prefabKey == prefabKey) waiting.Add(pending.data);
        }
        foreach (NpcData npcData in waiting)
        {
            pendingSpawns.Remove(npcData.id);
            if (IsSpawned(npcData.id)) continue;

            if (succeeded) InstantiateNpc(loadHandle.Result, prefabKey, npcData);
            else FallBackToDefault(prefabKey, npcData);
        }
    }

    private void FallBackToDefault(string unusablePrefabKey, NpcData data)
    {
        if (unusablePrefabKey == defaultPrefabKey)
        {
            Debug.LogError($"[NpcManager] Default NPC prefab '{defaultPrefabKey}' is unusable — NPC '{data.id}' will not render.");
            return;
        }
        RequestPrefab(defaultPrefabKey, data);
    }

    private static bool Succeeded(AsyncOperationHandle<GameObject> loadHandle)
    {
        return loadHandle.Status == AsyncOperationStatus.Succeeded && loadHandle.Result != null;
    }

    private void InstantiateNpc(GameObject prefab, string prefabKey, NpcData data)
    {
        if (prefab.GetComponent<NpcMarker>() == null)
        {
            Debug.LogWarning($"[NpcManager] Prefab for prefabKey '{prefabKey}' has no NpcMarker component — falling back to '{defaultPrefabKey}'.");
            FallBackToDefault(prefabKey, data);
            return;
        }

        Vector3 spawnPosition = WorldMapManager.Instance.CoordToWorldPos(data.mapX, data.mapY);
        GameObject npcObject = Instantiate(prefab, spawnPosition, Quaternion.identity, npcLayer);
        NpcMarker marker = npcObject.GetComponent<NpcMarker>();
        marker.Init(data);

        RegisterMarker(data.id, marker, CoordOf(data));
    }
}
