using System;
using Unity.AI.Navigation;
using UnityEngine;

[RequireComponent(typeof(NavMeshSurface))]
public class KingdomNavMesh : MonoBehaviour
{
    public static KingdomNavMesh Instance { get; private set; }

    [SerializeField] private float rebuildDelay = 0.25f;

    public bool IsReady { get; private set; }
    public event Action Ready;

    private NavMeshSurface surface;
    private AsyncOperation pendingUpdate;
    private float dueTime = -1f;

    private void Awake()
    {
        Instance = this;
        surface = GetComponent<NavMeshSurface>();
    }

    private void OnEnable()
    {
        BuildingManager.BuildingsChanged += MarkDirty;
        MarkDirty();
    }

    private void OnDisable()
    {
        BuildingManager.BuildingsChanged -= MarkDirty;
        if (Instance == this) Instance = null;
    }

    public void MarkDirty()
    {
        dueTime = Time.unscaledTime + rebuildDelay;
    }

    private void Update()
    {
        if (pendingUpdate != null)
        {
            if (!pendingUpdate.isDone) return;
            pendingUpdate = null;
            Finish();
        }
        if (dueTime < 0f || Time.unscaledTime < dueTime) return;
        dueTime = -1f;
        if (surface.navMeshData == null)
        {
            surface.BuildNavMesh();
            Finish();
            return;
        }
        pendingUpdate = surface.UpdateNavMesh(surface.navMeshData);
    }

    private void Finish()
    {
        bool first = !IsReady;
        IsReady = true;
        if (first) Ready?.Invoke();
    }
}
