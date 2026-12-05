using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;

public static class TroopAnimatorInstaller
{
    private const string AnimationRoot = "Assets/3rd Party/Toon_RTS/WesternKingdoms/animation";
    private const string ControllerFolder = "Assets/Animations/Controllers";
    private const string LegacyControllerPath = ControllerFolder + "/Troops.controller";
    private const string BaseControllerPath = ControllerFolder + "/TroopBase.controller";
    private const string CatalogPath = "Assets/TroopVisualCatalog.asset";

    public const string MarchingParam = "IsMarching";
    public const string CombatParam = "InCombat";
    public const string HitParam = "Hit";
    public const string DeathParam = "Die";
    public const string AttackParam = "Attack";
    public const string VariantParam = "Variant";

    private const string IdleState = "Idle";
    private const string WalkState = "Walk";
    private const string CombatIdleState = "CombatIdle";
    private const string CombatWalkState = "CombatWalk";
    private const string AttackAState = "AttackA";
    private const string AttackBState = "AttackB";
    private const string HitState = "Hit";
    private const string DeathState = "Death";

    private class ClipSet
    {
        public AnimationClip idle;
        public AnimationClip walk;
        public AnimationClip combatIdle;
        public AnimationClip combatWalk;
        public AnimationClip attackA;
        public AnimationClip attackB;
        public AnimationClip hit;
        public AnimationClip death;
    }

    private static readonly (string troopType, string folder, string prefix)[] UnitTypes =
    {
        ("infantry", "Infantry", "WK_infantry"),
        ("spearmen", "Spearman", "WK_spearman"),
        ("archer", "Archer", "WK_archer"),
        ("cavalry", "Cavalry", "WK_cavalry"),
    };

    [MenuItem("Tools/5KYears/Install Troop Animators")]
    public static void Install()
    {
        Dictionary<string, ClipSet> clipsByType = new Dictionary<string, ClipSet>();
        foreach ((string troopType, string folder, string prefix) in UnitTypes)
        {
            clipsByType[troopType] = LoadClipSet(Path.Combine(AnimationRoot, folder).Replace('\\', '/'), prefix);
        }

        AnimatorController baseController = EnsureBaseController();
        BuildStateMachine(baseController, clipsByType["infantry"]);
        EditorUtility.SetDirty(baseController);

        Dictionary<string, RuntimeAnimatorController> controllerByType = new Dictionary<string, RuntimeAnimatorController>
        {
            ["infantry"] = baseController,
        };
        foreach ((string troopType, _, _) in UnitTypes)
        {
            if (troopType == "infantry") continue;
            controllerByType[troopType] = EnsureOverride(troopType, baseController, clipsByType["infantry"], clipsByType[troopType]);
        }

        AssetDatabase.SaveAssets();
        AssignControllersFromCatalog(controllerByType);
        AssetDatabase.SaveAssets();
        Debug.Log("[TroopAnimators] Built TroopBase plus spearmen, archer and cavalry overrides and assigned them to the catalog prefabs");
    }

    private static ClipSet LoadClipSet(string folder, string prefix)
    {
        ClipSet set = new ClipSet
        {
            idle = LoadClip(folder, prefix, "01_idle", true),
            walk = LoadClip(folder, prefix, "02_walk", true),
            combatIdle = LoadClip(folder, prefix, "05_combat_idle", true),
            combatWalk = LoadClip(folder, prefix, "06_combat_walk", true),
            hit = LoadClip(folder, prefix, "09_take_damage", false),
        };
        set.attackA = LoadClip(folder, prefix, "07_attack_A", false) ?? LoadClip(folder, prefix, "07_attack", false);
        set.attackB = LoadClip(folder, prefix, "08_attack_B", false) ?? set.attackA;
        set.death = LoadClip(folder, prefix, "10_death_B", false) ?? LoadClip(folder, prefix, "10_death_A", false) ?? LoadClip(folder, prefix, "10_death", false);
        foreach (AnimationClip clip in new[] { set.idle, set.walk, set.combatIdle, set.combatWalk, set.attackA, set.hit })
        {
            if (clip == null) throw new InvalidDataException($"Missing a required clip under {folder} ({prefix})");
        }
        return set;
    }

    private static AnimationClip LoadClip(string folder, string prefix, string suffix, bool loop)
    {
        string path = $"{folder}/{prefix}_{suffix}.FBX";
        if (!File.Exists(path)) return null;
        EnsureLoopSetting(path, loop);
        foreach (Object asset in AssetDatabase.LoadAllAssetsAtPath(path))
        {
            if (asset is AnimationClip clip && !clip.name.StartsWith("__preview__")) return clip;
        }
        return null;
    }

    private static void EnsureLoopSetting(string path, bool loop)
    {
        ModelImporter importer = AssetImporter.GetAtPath(path) as ModelImporter;
        if (importer == null) return;
        ModelImporterClipAnimation[] clips = importer.clipAnimations;
        if (clips == null || clips.Length == 0) clips = importer.defaultClipAnimations;
        bool changed = false;
        foreach (ModelImporterClipAnimation clip in clips)
        {
            if (clip.loopTime == loop) continue;
            clip.loopTime = loop;
            changed = true;
        }
        if (!changed) return;
        importer.clipAnimations = clips;
        importer.SaveAndReimport();
    }

    private static AnimatorController EnsureBaseController()
    {
        Directory.CreateDirectory(ControllerFolder);
        if (AssetDatabase.LoadAssetAtPath<AnimatorController>(BaseControllerPath) == null
            && AssetDatabase.LoadAssetAtPath<AnimatorController>(LegacyControllerPath) != null)
        {
            AssetDatabase.RenameAsset(LegacyControllerPath, Path.GetFileNameWithoutExtension(BaseControllerPath));
        }
        AnimatorController controller = AssetDatabase.LoadAssetAtPath<AnimatorController>(BaseControllerPath);
        if (controller == null) controller = AnimatorController.CreateAnimatorControllerAtPath(BaseControllerPath);

        while (controller.layers.Length > 0) controller.RemoveLayer(0);
        while (controller.parameters.Length > 0) controller.RemoveParameter(0);
        foreach (Object sub in AssetDatabase.LoadAllAssetsAtPath(BaseControllerPath))
        {
            if (sub is AnimatorStateMachine || sub is AnimatorState || sub is AnimatorStateTransition || sub is AnimatorTransition)
                AssetDatabase.RemoveObjectFromAsset(sub);
        }

        controller.AddParameter(MarchingParam, AnimatorControllerParameterType.Bool);
        controller.AddParameter(CombatParam, AnimatorControllerParameterType.Bool);
        controller.AddParameter(HitParam, AnimatorControllerParameterType.Trigger);
        controller.AddParameter(DeathParam, AnimatorControllerParameterType.Trigger);
        controller.AddParameter(AttackParam, AnimatorControllerParameterType.Trigger);
        controller.AddParameter(VariantParam, AnimatorControllerParameterType.Int);
        controller.AddLayer("Base Layer");
        return controller;
    }

    private static void BuildStateMachine(AnimatorController controller, ClipSet clips)
    {
        AnimatorStateMachine machine = controller.layers[0].stateMachine;

        AnimatorState idle = AddState(machine, IdleState, clips.idle, new Vector3(0, 0));
        AnimatorState walk = AddState(machine, WalkState, clips.walk, new Vector3(300, 0));
        AnimatorState combatIdle = AddState(machine, CombatIdleState, clips.combatIdle, new Vector3(0, 150));
        AnimatorState combatWalk = AddState(machine, CombatWalkState, clips.combatWalk, new Vector3(300, 150));
        AnimatorState attackA = AddState(machine, AttackAState, clips.attackA, new Vector3(0, 300));
        AnimatorState attackB = AddState(machine, AttackBState, clips.attackB, new Vector3(300, 300));
        AnimatorState hit = AddState(machine, HitState, clips.hit, new Vector3(600, 150));
        AnimatorState death = AddState(machine, DeathState, clips.death, new Vector3(600, 300));
        machine.defaultState = idle;

        Instant(idle, walk).AddCondition(AnimatorConditionMode.If, 0, MarchingParam);
        Instant(walk, idle).AddCondition(AnimatorConditionMode.IfNot, 0, MarchingParam);

        Instant(idle, combatIdle).AddCondition(AnimatorConditionMode.If, 0, CombatParam);
        Instant(walk, combatIdle).AddCondition(AnimatorConditionMode.If, 0, CombatParam);
        Instant(combatIdle, idle).AddCondition(AnimatorConditionMode.IfNot, 0, CombatParam);
        Instant(combatWalk, walk).AddCondition(AnimatorConditionMode.IfNot, 0, CombatParam);

        Instant(combatIdle, combatWalk).AddCondition(AnimatorConditionMode.If, 0, MarchingParam);
        Instant(combatWalk, combatIdle).AddCondition(AnimatorConditionMode.IfNot, 0, MarchingParam);

        foreach (AnimatorState from in new[] { combatIdle, combatWalk })
        {
            AnimatorStateTransition toAttackA = Instant(from, attackA);
            toAttackA.duration = 0.05f;
            toAttackA.AddCondition(AnimatorConditionMode.If, 0, AttackParam);
            toAttackA.AddCondition(AnimatorConditionMode.Equals, 0, VariantParam);
            AnimatorStateTransition toAttackB = Instant(from, attackB);
            toAttackB.duration = 0.05f;
            toAttackB.AddCondition(AnimatorConditionMode.If, 0, AttackParam);
            toAttackB.AddCondition(AnimatorConditionMode.Equals, 1, VariantParam);
        }
        AfterCycle(attackA, combatIdle);
        AfterCycle(attackB, combatIdle);

        AnimatorStateTransition anyToHit = machine.AddAnyStateTransition(hit);
        anyToHit.hasExitTime = false;
        anyToHit.duration = 0.05f;
        anyToHit.canTransitionToSelf = false;
        anyToHit.AddCondition(AnimatorConditionMode.If, 0, HitParam);
        AfterCycle(hit, combatIdle);

        AnimatorStateTransition anyToDeath = machine.AddAnyStateTransition(death);
        anyToDeath.hasExitTime = false;
        anyToDeath.duration = 0.05f;
        anyToDeath.canTransitionToSelf = false;
        anyToDeath.AddCondition(AnimatorConditionMode.If, 0, DeathParam);
    }

    private static AnimatorState AddState(AnimatorStateMachine machine, string name, AnimationClip clip, Vector3 position)
    {
        AnimatorState state = machine.AddState(name, position);
        state.motion = clip;
        state.writeDefaultValues = false;
        return state;
    }

    private static AnimatorStateTransition Instant(AnimatorState from, AnimatorState to)
    {
        AnimatorStateTransition transition = from.AddTransition(to);
        transition.hasExitTime = false;
        transition.duration = 0.15f;
        return transition;
    }

    private static AnimatorStateTransition AfterCycle(AnimatorState from, AnimatorState to)
    {
        AnimatorStateTransition transition = from.AddTransition(to);
        transition.hasExitTime = true;
        transition.exitTime = 1f;
        transition.duration = 0.1f;
        return transition;
    }

    private static AnimatorOverrideController EnsureOverride(string troopType, AnimatorController baseController, ClipSet baseClips, ClipSet clips)
    {
        string path = $"{ControllerFolder}/Troop{char.ToUpperInvariant(troopType[0])}{troopType.Substring(1)}.overrideController";
        AnimatorOverrideController overrideController = AssetDatabase.LoadAssetAtPath<AnimatorOverrideController>(path);
        if (overrideController == null)
        {
            overrideController = new AnimatorOverrideController(baseController);
            AssetDatabase.CreateAsset(overrideController, path);
        }
        overrideController.runtimeAnimatorController = baseController;
        List<KeyValuePair<AnimationClip, AnimationClip>> overrides = new List<KeyValuePair<AnimationClip, AnimationClip>>
        {
            new KeyValuePair<AnimationClip, AnimationClip>(baseClips.idle, clips.idle),
            new KeyValuePair<AnimationClip, AnimationClip>(baseClips.walk, clips.walk),
            new KeyValuePair<AnimationClip, AnimationClip>(baseClips.combatIdle, clips.combatIdle),
            new KeyValuePair<AnimationClip, AnimationClip>(baseClips.combatWalk, clips.combatWalk),
            new KeyValuePair<AnimationClip, AnimationClip>(baseClips.attackA, clips.attackA),
            new KeyValuePair<AnimationClip, AnimationClip>(baseClips.attackB, clips.attackB),
            new KeyValuePair<AnimationClip, AnimationClip>(baseClips.hit, clips.hit),
        };
        if (baseClips.death != null && clips.death != null)
            overrides.Add(new KeyValuePair<AnimationClip, AnimationClip>(baseClips.death, clips.death));
        overrideController.ApplyOverrides(overrides);
        EditorUtility.SetDirty(overrideController);
        return overrideController;
    }

    private static void AssignControllersFromCatalog(Dictionary<string, RuntimeAnimatorController> controllerByType)
    {
        TroopVisualCatalog catalog = AssetDatabase.LoadAssetAtPath<TroopVisualCatalog>(CatalogPath);
        if (catalog == null)
        {
            Debug.LogWarning($"[TroopAnimators] No catalog at {CatalogPath}; controllers built but not assigned");
            return;
        }

        SerializedObject serializedCatalog = new SerializedObject(catalog);
        SerializedProperty entries = serializedCatalog.FindProperty("entries");
        Dictionary<string, string> controllerPathByPrefabPath = new Dictionary<string, string>();
        for (int index = 0; index < entries.arraySize; index++)
        {
            SerializedProperty entry = entries.GetArrayElementAtIndex(index);
            string troopType = entry.FindPropertyRelative("troopType").stringValue;
            Object prefab = entry.FindPropertyRelative("prefab").objectReferenceValue;
            if (prefab == null || !controllerByType.TryGetValue(troopType, out RuntimeAnimatorController controller)) continue;
            string prefabPath = AssetDatabase.GetAssetPath(prefab);
            string controllerPath = AssetDatabase.GetAssetPath(controller);
            if (controllerPathByPrefabPath.TryGetValue(prefabPath, out string existing) && existing != controllerPath)
            {
                Debug.LogWarning($"[TroopAnimators] {prefabPath} is used by more than one troop type; keeping {existing}");
                continue;
            }
            controllerPathByPrefabPath[prefabPath] = controllerPath;
        }

        foreach (KeyValuePair<string, string> pair in controllerPathByPrefabPath)
        {
            RuntimeAnimatorController controller = AssetDatabase.LoadAssetAtPath<RuntimeAnimatorController>(pair.Value);
            GameObject root = PrefabUtility.LoadPrefabContents(pair.Key);
            try
            {
                Animator animator = root.GetComponentInChildren<Animator>(true);
                if (animator == null)
                {
                    Debug.LogWarning($"[TroopAnimators] {pair.Key} has no Animator; skipped");
                    continue;
                }
                animator.runtimeAnimatorController = controller;
                animator.applyRootMotion = false;
                animator.cullingMode = AnimatorCullingMode.CullCompletely;
                PrefabUtility.SaveAsPrefabAsset(root, pair.Key);
                Debug.Log($"[TroopAnimators] {Path.GetFileName(pair.Key)} -> {Path.GetFileName(pair.Value)}");
            }
            finally
            {
                PrefabUtility.UnloadPrefabContents(root);
            }
        }
    }
}
