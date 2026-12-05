using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Opsive.BehaviorDesigner.AddOns.MovementPack.Runtime.Tasks;
using Opsive.BehaviorDesigner.Runtime.Tasks.Actions;
using Opsive.BehaviorDesigner.Runtime.Tasks.Events;
using Opsive.GraphDesigner.Runtime.Serialization;
using Opsive.GraphDesigner.Runtime.Variables;
using UnityEditor;
using UnityEngine;
using UnityEngine.AI;
using BehaviorTreeComponent = Opsive.BehaviorDesigner.Runtime.Wrappers.BehaviorTree;
using SubtreeAsset = Opsive.BehaviorDesigner.Runtime.Wrappers.Subtree;

public static class VillagerInstaller
{
    public const string PrefabPath = "Assets/Prefabs/Units/Villager.prefab";
    public const string BehaviorFolder = "Assets/Behaviors";
    public const string WanderSubtreePath = BehaviorFolder + "/VillagerWander.asset";
    public const string PatrolSubtreePath = BehaviorFolder + "/VillagerPatrol.asset";
    private const string WorkerPrefabPath = "Assets/Prefabs/Units/WK_Worker_B.prefab";
    private const string WorkerClipFolder = "Assets/3rd Party/Toon_RTS/WesternKingdoms/animation/Worker";
    private const string BaseControllerPath = "Assets/Animations/Controllers/TroopBase.controller";
    private const string ControllerPath = "Assets/Animations/Controllers/Villager.overrideController";
    private const float AgentRadius = 0.3f;
    private const float AgentHeight = 1.8f;
    private const float WanderMargin = 2f;

    private static readonly (string original, string worker)[] ClipOverrides =
    {
        ("WK_infantry_05_combat_idle", "WK_worker_01_idle"),
        ("WK_infantry_02_walk", "WK_worker_02_walk"),
    };

    [MenuItem("Tools/5KYears/Build Villager")]
    public static void Build()
    {
        AnimatorOverrideController controller = BuildController();
        GameObject worker = AssetDatabase.LoadAssetAtPath<GameObject>(WorkerPrefabPath);
        if (worker == null) throw new InvalidDataException($"{WorkerPrefabPath} not found");
        Vector2 cityBounds = KingdomTerrainInstaller.ReadCityBounds();

        EnsureFolder(BehaviorFolder);
        EnsureSubtree(WanderSubtreePath, subtree => AuthorWander(subtree, cityBounds));
        EnsureSubtree(PatrolSubtreePath, AuthorPatrol);

        GameObject root = new GameObject("Villager");
        try
        {
            GameObject model = (GameObject)PrefabUtility.InstantiatePrefab(worker, root.transform);
            model.name = "Model";
            model.transform.localPosition = Vector3.zero;
            model.transform.localRotation = Quaternion.identity;
            Animator animator = model.GetComponentInChildren<Animator>();
            if (animator == null) animator = model.AddComponent<Animator>();
            animator.runtimeAnimatorController = controller;
            animator.applyRootMotion = false;

            NavMeshAgent agent = root.AddComponent<NavMeshAgent>();
            agent.radius = AgentRadius;
            agent.height = AgentHeight;
            agent.speed = 1.2f;
            agent.acceleration = 4f;
            agent.angularSpeed = 240f;
            agent.stoppingDistance = 0.2f;
            agent.obstacleAvoidanceType = ObstacleAvoidanceType.LowQualityObstacleAvoidance;

            VillagerMotion motion = root.AddComponent<VillagerMotion>();
            UiBuild.Set(motion, "animator", animator);

            BehaviorTreeComponent tree = root.AddComponent<BehaviorTreeComponent>();
            tree.StartWhenEnabled = false;

            PrefabUtility.SaveAsPrefabAsset(root, PrefabPath);
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(root);
        }
        AssetDatabase.SaveAssets();
        Debug.Log($"[Villager] Built {PrefabPath}; behaviours live in {BehaviorFolder} and are only created when missing");
    }

    [MenuItem("GameObject/5KYears/Waypoint Route", false, 10)]
    public static void CreateRoute()
    {
        GameObject route = new GameObject("Waypoint Route");
        route.AddComponent<WaypointRoute>();
        Vector3 origin = SceneView.lastActiveSceneView != null ? SceneView.lastActiveSceneView.pivot : Vector3.zero;
        origin.y = 0f;
        route.transform.position = origin;
        Vector3[] offsets = { new Vector3(-4f, 0f, 0f), new Vector3(0f, 0f, 4f), new Vector3(4f, 0f, 0f) };
        for (int index = 0; index < offsets.Length; index++)
        {
            GameObject flag = new GameObject($"Flag {index + 1}");
            flag.transform.SetParent(route.transform, false);
            flag.transform.localPosition = offsets[index];
        }
        Undo.RegisterCreatedObjectUndo(route, "Create Waypoint Route");
        Selection.activeGameObject = route;
    }

    private static SubtreeAsset EnsureSubtree(string path, Action<SubtreeAsset> author)
    {
        SubtreeAsset existing = AssetDatabase.LoadAssetAtPath<SubtreeAsset>(path);
        if (existing != null) return existing;
        SubtreeAsset subtree = ScriptableObject.CreateInstance<SubtreeAsset>();
        subtree.name = Path.GetFileNameWithoutExtension(path);
        author(subtree);
        subtree.Serialize();
        AssetDatabase.CreateAsset(subtree, path);
        Debug.Log($"[Villager] Authored {path}");
        return subtree;
    }

    private static void AuthorWander(SubtreeAsset subtree, Vector2 cityBounds)
    {
        Wander wander = new Wander();
        wander.Bounds = Wander.WanderBounds.Box;
        BehaviorTaskFields.SetValue(wander, "m_BoundsCenter", Vector3.zero);
        BehaviorTaskFields.SetValue(wander, "m_BoundsSize", new Vector3(cityBounds.x * 0.5f - WanderMargin, 5f, cityBounds.y * 0.5f - WanderMargin));
        BehaviorTaskFields.SetValue(wander, "m_DestinationRetries", 4);
        BehaviorTaskFields.SetRange(wander, "m_WanderDistance", 3f, 8f);
        BehaviorTaskFields.SetRange(wander, "m_WanderDegrees", -120f, 120f);
        BehaviorTaskFields.SetRange(wander, "m_WaitAtDestinationDuration", 1f, 4f);
        BehaviorTaskFields.SetRange(wander, "m_DestinationSelectionDistance", 0.3f, 0.8f);
        AddSingleAction(subtree, wander);
    }

    private static void AuthorPatrol(SubtreeAsset subtree)
    {
        SharedVariable<GameObject[]> waypoints = new SharedVariable<GameObject[]>();
        waypoints.Name = VillagerSpawner.WaypointsVariable;
        waypoints.ID = SerializableGuid.NewGuid();
        waypoints.Scope = SharedVariable.SharingScope.Graph;
        subtree.SharedVariables = new SharedVariable[] { waypoints };

        Patrol patrol = new Patrol();
        BehaviorTaskFields.SetVariable(patrol, "m_Waypoints", waypoints);
        BehaviorTaskFields.SetValue(patrol, "m_ClosestWaypointStart", true);
        BehaviorTaskFields.SetValue(patrol, "m_PingPongPatrol", false);
        BehaviorTaskFields.SetRange(patrol, "m_WaypointPauseDuration", 1f, 3f);
        AddSingleAction(subtree, patrol);
    }

    private static void AddSingleAction(SubtreeAsset subtree, Opsive.BehaviorDesigner.Runtime.Tasks.Task task)
    {
        StackedAction node = new StackedAction();
        node.Add(task);
        node.Index = 0;
        node.ParentIndex = ushort.MaxValue;
        node.SiblingIndex = 0;

        Start start = new Start();
        start.Index = 0;
        start.ConnectedIndex = 0;
        start.Enabled = true;

        subtree.AddNode(node);
        subtree.AddNode(start);
    }

    private static AnimatorOverrideController BuildController()
    {
        RuntimeAnimatorController baseController = AssetDatabase.LoadAssetAtPath<RuntimeAnimatorController>(BaseControllerPath);
        if (baseController == null) throw new InvalidDataException($"{BaseControllerPath} not found");
        AnimatorOverrideController controller = AssetDatabase.LoadAssetAtPath<AnimatorOverrideController>(ControllerPath);
        if (controller == null)
        {
            controller = new AnimatorOverrideController(baseController);
            AssetDatabase.CreateAsset(controller, ControllerPath);
        }
        controller.runtimeAnimatorController = baseController;
        List<KeyValuePair<AnimationClip, AnimationClip>> overrides = new List<KeyValuePair<AnimationClip, AnimationClip>>();
        controller.GetOverrides(overrides);
        for (int index = 0; index < overrides.Count; index++)
        {
            AnimationClip original = overrides[index].Key;
            foreach ((string originalName, string workerName) in ClipOverrides)
            {
                if (original == null || original.name != originalName) continue;
                overrides[index] = new KeyValuePair<AnimationClip, AnimationClip>(original, LoadWorkerClip(workerName));
            }
        }
        controller.ApplyOverrides(overrides);
        EditorUtility.SetDirty(controller);
        return controller;
    }

    private static AnimationClip LoadWorkerClip(string name)
    {
        string path = $"{WorkerClipFolder}/{name}.FBX";
        AnimationClip clip = AssetDatabase.LoadAllAssetRepresentationsAtPath(path)
            .OfType<AnimationClip>()
            .FirstOrDefault(candidate => !candidate.name.StartsWith("__preview__"));
        if (clip == null) throw new InvalidDataException($"No animation clip in {path}");
        return clip;
    }

    private static void EnsureFolder(string folder)
    {
        if (AssetDatabase.IsValidFolder(folder)) return;
        int split = folder.LastIndexOf('/');
        string parent = folder.Substring(0, split);
        EnsureFolder(parent);
        AssetDatabase.CreateFolder(parent, folder.Substring(split + 1));
    }
}
