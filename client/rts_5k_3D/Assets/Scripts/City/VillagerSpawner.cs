using System.Collections.Generic;
using Opsive.BehaviorDesigner.AddOns.MovementPack.Runtime.Tasks;
using UnityEngine;
using UnityEngine.AI;
using BehaviorTreeComponent = Opsive.BehaviorDesigner.Runtime.BehaviorTree;
using SubtreeAsset = Opsive.BehaviorDesigner.Runtime.Subtree;

public class VillagerSpawner : MonoBehaviour
{
    public const string WaypointsVariable = "Waypoints";

    [SerializeField] private GameObject villagerPrefab;
    [SerializeField] private SubtreeAsset wanderSubtree;
    [SerializeField] private SubtreeAsset patrolSubtree;
    [SerializeField] private int wanderers = 6;
    [SerializeField] private float sampleRadius = 3f;
    [SerializeField] private int placementAttempts = 30;

    private readonly List<GameObject> villagers = new List<GameObject>();
    private bool subscribed;

    private void OnEnable()
    {
        TrySubscribe();
    }

    private void Update()
    {
        if (!subscribed) TrySubscribe();
    }

    private void TrySubscribe()
    {
        KingdomNavMesh navMesh = KingdomNavMesh.Instance;
        if (navMesh == null) return;
        subscribed = true;
        if (navMesh.IsReady) Spawn();
        else navMesh.Ready += Spawn;
    }

    private void OnDisable()
    {
        if (KingdomNavMesh.Instance != null) KingdomNavMesh.Instance.Ready -= Spawn;
        subscribed = false;
        foreach (GameObject villager in villagers)
            if (villager != null) Destroy(villager);
        villagers.Clear();
    }

    private void Spawn()
    {
        if (villagerPrefab == null || BuildingManager.Instance == null || villagers.Count > 0) return;
        Rect bounds = BuildingManager.Instance.CityBounds;

        if (wanderSubtree != null)
        {
            for (int index = 0; index < wanderers; index++)
            {
                if (!TryFindSpot(bounds, out Vector3 spot)) continue;
                SpawnVillager($"Villager {index + 1}", spot, wanderSubtree, null);
            }
        }

        if (patrolSubtree == null) return;
        foreach (WaypointRoute route in FindObjectsByType<WaypointRoute>(FindObjectsSortMode.None))
        {
            GameObject[] points = route.Points;
            if (points.Length < 2) continue;
            for (int index = 0; index < route.Villagers; index++)
            {
                Vector3 start = points[index % points.Length].transform.position;
                if (!NavMesh.SamplePosition(start, out NavMeshHit hit, sampleRadius, NavMesh.AllAreas)) continue;
                SpawnVillager($"{route.name} walker {index + 1}", hit.position, patrolSubtree, route);
            }
        }
    }

    private void SpawnVillager(string villagerName, Vector3 spot, SubtreeAsset subtree, WaypointRoute route)
    {
        GameObject villager = Instantiate(villagerPrefab, spot, Quaternion.Euler(0f, Random.Range(0f, 360f), 0f), transform);
        villager.name = villagerName;
        villagers.Add(villager);

        BehaviorTreeComponent tree = villager.GetComponent<BehaviorTreeComponent>();
        if (tree == null) return;
        tree.StartWhenEnabled = false;
        tree.Subgraph = subtree;
        if (!tree.StartBehavior())
        {
            Debug.LogWarning($"[Villagers] {villagerName} could not start {subtree.name}", villager);
            return;
        }
        if (route != null) ApplyRoute(tree, route, villagerName);
    }

    private static void ApplyRoute(BehaviorTreeComponent tree, WaypointRoute route, string villagerName)
    {
        GameObject[] points = route.Points;
        Patrol patrol = tree.FindTask<Patrol>();
        if (patrol == null)
        {
            Debug.LogWarning($"[Villagers] {villagerName}: patrol subtree has no Patrol task", tree);
            return;
        }
        if (!tree.SetVariableValue(WaypointsVariable, points))
            BehaviorTaskFields.SetValue(patrol, "m_Waypoints", points);
        BehaviorTaskFields.SetValue(patrol, "m_PingPongPatrol", route.PingPong);
        BehaviorTaskFields.SetValue(patrol, "m_RandomPatrol", route.RandomOrder);
        BehaviorTaskFields.SetRange(patrol, "m_WaypointPauseDuration", route.PauseSeconds.x, route.PauseSeconds.y);
        patrol.DetermineWaypointIndex();
    }

    private bool TryFindSpot(Rect bounds, out Vector3 spot)
    {
        for (int attempt = 0; attempt < placementAttempts; attempt++)
        {
            Vector3 candidate = new Vector3(Random.Range(bounds.xMin, bounds.xMax), 0f, Random.Range(bounds.yMin, bounds.yMax));
            if (NavMesh.SamplePosition(candidate, out NavMeshHit hit, sampleRadius, NavMesh.AllAreas))
            {
                spot = hit.position;
                return true;
            }
        }
        spot = Vector3.zero;
        return false;
    }
}
