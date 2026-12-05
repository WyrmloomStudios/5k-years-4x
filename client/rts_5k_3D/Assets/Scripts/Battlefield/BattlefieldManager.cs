using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.SceneManagement;

public class BattlefieldManager : ViewportStreamer<BattlefieldCellData, BattlefieldCellMarker>
{
    public static BattlefieldManager Instance { get; private set; }

    [Header("Bodies")]
    [Tooltip("Bodies drawn in a cell = sqrt(casualties) × this, capped below.")]
    [SerializeField] private float bodiesPerSqrtCasualties = 1.5f;
    [Tooltip("Cap on bodies drawn for one cell however many died there.")]
    [SerializeField] private int maxBodiesPerCell = 150;
    [Tooltip("Bodies shared across every cell in view; cells get a slice proportional to their desired count so no cell is left bare.")]
    [SerializeField] private int globalBodyBudget = 900;
    [Tooltip("Blood pools in a cell = sqrt(casualties) × this, capped below; independent of the body budget so the red carpet shows the full extent.")]
    [SerializeField] private float bloodPerSqrtCasualties = 0.85f;
    [SerializeField] private int maxBloodPerCell = 65;
    [Tooltip("Gaussian spread of bodies and blood around a cell centre, in half-cells; higher bleeds further into neighbours and softens the grid.")]
    [SerializeField] private float placementSpread = 0.55f;

    public float CellSize { get; private set; } = 4f;
    public float BodiesPerSqrtCasualties => bodiesPerSqrtCasualties;
    public int MaxBodiesPerCell => maxBodiesPerCell;
    public float BloodPerSqrtCasualties => bloodPerSqrtCasualties;
    public int MaxBloodPerCell => maxBloodPerCell;
    public float PlacementSpread => placementSpread;

    private readonly HashSet<string> lastSnapshotIds = new HashSet<string>();
    private bool budgetDirty;
    private float nextReconcile;
    private const float ReconcileSeconds = 10f;

    private void LateUpdate()
    {
        if (!budgetDirty && Time.time < nextReconcile) return;
        budgetDirty = false;
        nextReconcile = Time.time + ReconcileSeconds;
        AllocateBodyBudget();
    }

    private void AllocateBodyBudget()
    {
        float desiredTotal = 0f;
        foreach (BattlefieldCellMarker marker in SpawnedMarkerValues)
            if (marker != null) desiredTotal += marker.DesiredBodies;
        float scale = desiredTotal > globalBodyBudget && desiredTotal > 0f ? globalBodyBudget / desiredTotal : 1f;
        foreach (BattlefieldCellMarker marker in SpawnedMarkerValues)
        {
            if (marker == null) continue;
            int allotment = Mathf.FloorToInt(marker.DesiredBodies * scale);
            if (marker.DesiredBodies > 0 && allotment < 1) allotment = 1;
            marker.SetBodyAllotment(allotment);
        }
    }

    public void RepaintAll()
    {
        foreach (BattlefieldCellMarker marker in SpawnedMarkerValues)
            if (marker != null) marker.Repaint();
        budgetDirty = true;
    }

    protected override void OnMarkerDespawned(string id, BattlefieldCellMarker marker)
    {
        budgetDirty = true;
    }

    public static BattlefieldManager Ensure(Scene? scene = null)
    {
        if (Instance != null) return Instance;
        GameObject holder = new GameObject("BattlefieldManager");
        if (scene.HasValue && scene.Value.IsValid() && scene.Value.isLoaded)
            SceneManager.MoveGameObjectToScene(holder, scene.Value);
        Instance = holder.AddComponent<BattlefieldManager>();
        return Instance;
    }

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;
        CorpseField.Ensure(gameObject.scene);
        BattlefieldDecals.Ensure(gameObject.scene);
    }

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    protected override async Task<BattlefieldCellData[]> FetchInBounds(int minX, int minY, int maxX, int maxY)
    {
        string endpoint = $"/battlefields?minX={minX}&minY={minY}&maxX={maxX}&maxY={maxY}";
        BattlefieldsResponse response = await ApiClient.Instance.Get<BattlefieldsResponse>(endpoint);
        if (response == null) return null;
        if (response.cellSize > 0f) CellSize = response.cellSize;
        lastSnapshotIds.Clear();
        if (response.cells != null)
            foreach (BattlefieldCellData cell in response.cells)
                if (cell != null) lastSnapshotIds.Add(IdOf(cell));
        return response.cells;
    }

    protected override void OnViewportApplied(int minX, int minY, int maxX, int maxY)
    {
        List<string> gone = new List<string>();
        foreach (BattlefieldCellMarker marker in SpawnedMarkerValues)
        {
            if (marker == null || lastSnapshotIds.Contains(marker.CellId)) continue;
            if (!CellTouchesRect(marker.CellX, marker.CellY, minX, minY, maxX, maxY)) continue;
            gone.Add(marker.CellId);
        }
        foreach (string id in gone) Despawn(id);
    }

    private bool CellTouchesRect(int cellX, int cellY, int minX, int minY, int maxX, int maxY)
    {
        float cellMinX = cellX * CellSize;
        float cellMinY = cellY * CellSize;
        float cellMaxX = cellMinX + CellSize;
        float cellMaxY = cellMinY + CellSize;
        return cellMaxX >= minX && cellMinX <= maxX && cellMaxY >= minY && cellMinY <= maxY;
    }

    protected override string IdOf(BattlefieldCellData data) => $"{data.cellX},{data.cellY}";

    protected override Vector2Int CoordOf(BattlefieldCellData data)
        => new Vector2Int(Mathf.RoundToInt((data.cellX + 0.5f) * CellSize), Mathf.RoundToInt((data.cellY + 0.5f) * CellSize));

    protected override void SpawnMarker(BattlefieldCellData data)
    {
        if (data.casualties <= 0f) return;
        GameObject holder = new GameObject($"Battlefield {data.cellX},{data.cellY}");
        holder.transform.SetParent(transform, false);
        BattlefieldCellMarker marker = holder.AddComponent<BattlefieldCellMarker>();
        marker.Identify(IdOf(data), data.cellX, data.cellY);
        marker.Apply(data, CellSize);
        RegisterMarker(IdOf(data), marker, CoordOf(data));
        budgetDirty = true;
    }

    protected override void UpdateMarker(BattlefieldCellMarker marker, BattlefieldCellData data)
    {
        if (data.casualties <= 0f)
        {
            Despawn(IdOf(data));
            return;
        }
        marker.Apply(data, CellSize);
        budgetDirty = true;
    }

    public void HandleCellsChanged(float cellSize, BattlefieldCellData[] cells)
    {
        if (cells == null) return;
        if (cellSize > 0f) CellSize = cellSize;
        foreach (BattlefieldCellData cell in cells)
        {
            if (cell == null) continue;
            string id = IdOf(cell);
            if (TryGetMarker(id, out BattlefieldCellMarker marker))
            {
                UpdateMarker(marker, cell);
                continue;
            }
            Vector2Int coord = CoordOf(cell);
            if (!IsInsideFetchedRect(coord.x, coord.y)) continue;
            SpawnMarker(cell);
        }
    }
}

[System.Serializable]
public class BattlefieldCellData
{
    public int cellX;
    public int cellY;
    public float casualties;
    public BattlefieldMixEntry[] mix;
    public string lastAt;
}

[System.Serializable]
public class BattlefieldMixEntry
{
    public string type;
    public string faction;
    public int tier;
    public float count;
}

[System.Serializable]
public class BattlefieldsResponse
{
    public float cellSize;
    public BattlefieldCellData[] cells;
}
