using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;

public class NodeManager : ViewportStreamer<NodeData, NodeMarker>
{
    public static NodeManager Instance { get; private set; }

    [Header("References")]
    [SerializeField] private Transform nodeLayer;

    [Header("Prefabs")]
    [Tooltip("Fallback prefab when a node's modelKey isn't a valid addressable (or the load fails). Optional — when empty, such nodes simply don't render.")]
    [SerializeField] private GameObject defaultNodePrefab;
    [SerializeField] private Vector3 fallbackColliderSize = new Vector3(2f, 1f, 2f);

    [Header("Info panel")]
    [Tooltip("World-space panel settings and document shown above a selected node. Wired by Tools/5KYears/Install Node Panel UI.")]
    [SerializeField] private UnityEngine.UIElements.PanelSettings worldPanelSettings;
    [SerializeField] private UnityEngine.UIElements.VisualTreeAsset nodePanelTree;
    [Tooltip("Local offset of the panel inside the billboarded pivot; negative Z lifts it toward the camera.")]
    [SerializeField] private Vector3 nodePanelOffset = new Vector3(0f, 0f, -2.5f);

    private readonly Dictionary<string, AsyncOperationHandle<GameObject>> prefabHandles = new();
    private readonly Dictionary<string, NodeData> pendingSpawns = new();

    private void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
        BattlefieldManager.Ensure(gameObject.scene);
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

    protected override async Task<NodeData[]> FetchInBounds(int minX, int minY, int maxX, int maxY)
    {
        string endpoint = $"/nodes?minX={minX}&minY={minY}&maxX={maxX}&maxY={maxY}";
        NodesResponse response = await ApiClient.Instance.Get<NodesResponse>(endpoint);
        return response?.nodes;
    }

    protected override string IdOf(NodeData data) => data.id;

    protected override Vector2Int CoordOf(NodeData data)
        => new Vector2Int(Mathf.RoundToInt(data.mapX), Mathf.RoundToInt(data.mapY));

    protected override void UpdateMarker(NodeMarker marker, NodeData data) => marker.ApplyData(data.data);

    protected override void SpawnMarker(NodeData data)
    {
        if (string.IsNullOrEmpty(data.modelKey))
        {
            InstantiateNode(defaultNodePrefab, data);
            return;
        }

        if (prefabHandles.TryGetValue(data.modelKey, out AsyncOperationHandle<GameObject> existingHandle))
        {
            if (existingHandle.IsDone)
            {
                InstantiateNode(PrefabFrom(existingHandle), data);
            }
            else
            {
                pendingSpawns[data.id] = data;
            }
            return;
        }

        pendingSpawns[data.id] = data;
        AsyncOperationHandle<GameObject> loadHandle = Addressables.LoadAssetAsync<GameObject>(data.modelKey);
        prefabHandles[data.modelKey] = loadHandle;
        loadHandle.Completed += (completedHandle) => OnPrefabLoaded(data.modelKey, completedHandle);
    }

    protected override void OnViewportApplied(int minX, int minY, int maxX, int maxY)
    {
        List<string> pendingToDrop = new List<string>();
        foreach (KeyValuePair<string, NodeData> entry in pendingSpawns)
        {
            NodeData pendingData = entry.Value;
            bool outsideRect = pendingData.mapX < minX || pendingData.mapX > maxX
                            || pendingData.mapY < minY || pendingData.mapY > maxY;
            if (outsideRect) pendingToDrop.Add(entry.Key);
        }
        foreach (string nodeId in pendingToDrop) pendingSpawns.Remove(nodeId);
    }

    public override void Despawn(string nodeId)
    {
        pendingSpawns.Remove(nodeId);
        base.Despawn(nodeId);
    }

    public void HandleNodesSpawned(NodeData[] nodes)
    {
        if (nodes == null) return;
        foreach (NodeData nodeData in nodes)
        {
            if (nodeData == null) continue;
            if (!IsInsideFetchedRect(Mathf.RoundToInt(nodeData.mapX), Mathf.RoundToInt(nodeData.mapY))) continue;
            if (IsSpawned(nodeData.id)) continue;

            SpawnMarker(nodeData);
        }
    }

    public void HandleNodesRemoved(NodeRemovedEntry[] nodes)
    {
        if (nodes == null) return;
        foreach (NodeRemovedEntry entry in nodes)
        {
            if (entry == null) continue;
            Despawn(entry.nodeId);
        }
    }

    public bool TryGetNode(string nodeId, out NodeMarker marker) => TryGetMarker(nodeId, out marker);

    public void HandleNodeDataChanged(string nodeId, NodeResourceData data)
    {
        if (TryGetMarker(nodeId, out NodeMarker marker)) marker.ApplyData(data);
    }

    public void HandleNodeOccupancyChanged(NodeOccupancyChangedMessage msg)
    {
        if (msg == null) return;
        if (!TryGetMarker(msg.nodeId, out NodeMarker marker)) return;

        marker.SetOccupant(
            msg.occupiedByMarchId,
            msg.occupantKingdomId,
            msg.occupantKingdomName,
            msg.occupantPlayerName);
    }

    private void OnPrefabLoaded(string modelKey, AsyncOperationHandle<GameObject> loadHandle)
    {
        if (this == null) return;

        if (loadHandle.Status != AsyncOperationStatus.Succeeded)
        {
            Debug.LogWarning($"[NodeManager] Addressable load failed for modelKey '{modelKey}' — using default prefab.");
        }
        GameObject prefab = PrefabFrom(loadHandle);

        List<NodeData> readyToSpawn = new List<NodeData>();
        foreach (NodeData pendingData in pendingSpawns.Values)
        {
            if (pendingData.modelKey == modelKey) readyToSpawn.Add(pendingData);
        }
        foreach (NodeData nodeData in readyToSpawn)
        {
            pendingSpawns.Remove(nodeData.id);
            if (IsSpawned(nodeData.id)) continue;

            InstantiateNode(prefab, nodeData);
        }
    }

    private GameObject PrefabFrom(AsyncOperationHandle<GameObject> loadHandle)
    {
        return loadHandle.Status == AsyncOperationStatus.Succeeded && loadHandle.Result != null
            ? loadHandle.Result
            : defaultNodePrefab;
    }

    private void InstantiateNode(GameObject prefab, NodeData nodeData)
    {
        if (prefab == null) return;

        Vector3 spawnPosition = WorldMapManager.Instance.CoordToWorldPos(nodeData.mapX, nodeData.mapY);
        GameObject nodeObject = Instantiate(prefab, spawnPosition, Quaternion.identity, nodeLayer);
        NodeMarker marker = nodeObject.GetComponent<NodeMarker>();
        if (marker == null) marker = nodeObject.AddComponent<NodeMarker>();
        marker.Init(nodeData);
        MakeSelectable(nodeObject);

        RegisterMarker(nodeData.id, marker, CoordOf(nodeData));
    }

    private void MakeSelectable(GameObject nodeObject)
    {
        nodeObject.layer = LayerMask.NameToLayer("Selectable");

        if (nodeObject.GetComponentInChildren<Collider>() == null)
        {
            BoxCollider collider = nodeObject.AddComponent<BoxCollider>();
            Renderer[] renderers = nodeObject.GetComponentsInChildren<Renderer>();
            if (renderers.Length > 0)
            {
                Bounds bounds = renderers[0].bounds;
                for (int index = 1; index < renderers.Length; index++) bounds.Encapsulate(renderers[index].bounds);
                Transform nodeTransform = nodeObject.transform;
                collider.center = nodeTransform.InverseTransformPoint(bounds.center);
                Vector3 localSize = nodeTransform.InverseTransformVector(bounds.size);
                collider.size = new Vector3(Mathf.Abs(localSize.x), Mathf.Abs(localSize.y), Mathf.Abs(localSize.z));
            }
            else
            {
                collider.center = new Vector3(0f, fallbackColliderSize.y * 0.5f, 0f);
                collider.size = fallbackColliderSize;
            }
        }

        NodeSelectable selectable = nodeObject.GetComponent<NodeSelectable>();
        if (selectable == null) selectable = nodeObject.AddComponent<NodeSelectable>();
        selectable.SetInfoPanel(BuildInfoPanel(nodeObject));
    }

    private NodeInfoPanel BuildInfoPanel(GameObject nodeObject)
    {
        if (worldPanelSettings == null || nodePanelTree == null) return null;

        GameObject pivot = new GameObject("InfoPanelPivot");
        pivot.transform.SetParent(nodeObject.transform, false);
        pivot.AddComponent<Billboard>();

        GameObject panelObject = new GameObject("InfoPanel");
        panelObject.layer = LayerMask.NameToLayer("Ignore Raycast");
        panelObject.transform.SetParent(pivot.transform, false);
        panelObject.transform.localPosition = nodePanelOffset;

        UnityEngine.UIElements.UIDocument document = panelObject.AddComponent<UnityEngine.UIElements.UIDocument>();
        document.panelSettings = worldPanelSettings;
        document.visualTreeAsset = nodePanelTree;
        document.worldSpaceSizeMode = UnityEngine.UIElements.UIDocument.WorldSpaceSizeMode.Dynamic;
        document.pivot = UnityEngine.UIElements.Pivot.BottomCenter;
        document.pivotReferenceSize = UnityEngine.UIElements.PivotReferenceSize.Layout;

        return panelObject.AddComponent<NodeInfoPanel>();
    }
}
