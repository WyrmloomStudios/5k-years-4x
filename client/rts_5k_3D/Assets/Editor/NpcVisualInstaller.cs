using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;

public static class NpcVisualInstaller
{
    private const string MarkerPrefabPath = "Assets/Prefabs/NpcMarker.prefab";
    private const string ModelPrefabFolder = "Assets/Prefabs/Npcs/Models";
    private const string VisualPrefabFolder = "Assets/Prefabs/Npcs";
    private const string AddressPrefix = "npcs/";
    private const string ModelChildName = "Model";
    private const string MountName = "Mesh";
    private const string ControllerFolder = "Assets/Animations/Controllers";
    private const string MovingParameter = "IsMarching";
    private const string CombatParameter = "InCombat";
    private const string DeathParameter = "Die";
    private const string IdleClip = "idle";
    private const string WalkClip = "walk";
    private const string AttackClip = "attack";
    private const string DeathClip = "death";

    [MenuItem("Tools/5KYears/Install NPC Visuals")]
    public static void Install()
    {
        GameObject marker = AssetDatabase.LoadAssetAtPath<GameObject>(MarkerPrefabPath);
        if (marker == null) throw new InvalidDataException($"{MarkerPrefabPath} not found");
        if (!AssetDatabase.IsValidFolder(ModelPrefabFolder))
        {
            Debug.LogWarning($"[NpcVisuals] {ModelPrefabFolder} is empty; import an NPC model first");
            return;
        }
        EnsureFolder(VisualPrefabFolder);

        int built = 0;
        foreach (string guid in AssetDatabase.FindAssets("t:Prefab", new[] { ModelPrefabFolder }))
        {
            string modelPath = AssetDatabase.GUIDToAssetPath(guid);
            GameObject model = AssetDatabase.LoadAssetAtPath<GameObject>(modelPath);
            if (model == null) continue;
            string visualPath = BuildVisual(marker, model);
            GeneratedModels.RegisterAddress(visualPath, AddressPrefix + SnakeCase(model.name));
            built++;
        }
        AssetDatabase.SaveAssets();
        Debug.Log($"[NpcVisuals] {built} NPC visual prefab(s) installed under {VisualPrefabFolder}");
    }

    private static string BuildVisual(GameObject marker, GameObject model)
    {
        string path = $"{VisualPrefabFolder}/{model.name}.prefab";
        GameObject root = AssetDatabase.LoadAssetAtPath<GameObject>(path) != null
            ? PrefabUtility.LoadPrefabContents(path)
            : (GameObject)PrefabUtility.InstantiatePrefab(marker);
        bool loadedContents = AssetDatabase.LoadAssetAtPath<GameObject>(path) != null;
        try
        {
            Transform modelRoot = root.transform.Find(ModelChildName);
            if (modelRoot == null) throw new InvalidDataException($"{MarkerPrefabPath} has no {ModelChildName} child");
            Transform previous = modelRoot.Find(MountName);
            if (previous != null) Object.DestroyImmediate(previous.gameObject);

            MeshRenderer placeholder = modelRoot.GetComponent<MeshRenderer>();
            if (placeholder != null) placeholder.enabled = false;

            GameObject mounted = (GameObject)PrefabUtility.InstantiatePrefab(model, modelRoot);
            mounted.name = MountName;
            mounted.transform.localPosition = Vector3.zero;
            mounted.transform.localRotation = Quaternion.identity;
            mounted.transform.localScale = Vector3.one;
            foreach (Transform child in mounted.GetComponentsInChildren<Transform>(true)) child.gameObject.layer = root.layer;
            WireAnimation(root, mounted, model);

            root.name = model.name;
            PrefabUtility.SaveAsPrefabAsset(root, path);
        }
        finally
        {
            if (loadedContents) PrefabUtility.UnloadPrefabContents(root);
            else Object.DestroyImmediate(root);
        }
        return path;
    }

    private static void WireAnimation(GameObject root, GameObject mounted, GameObject model)
    {
        Animator animator = mounted.GetComponentInChildren<Animator>(true);
        NpcAnimator body = root.GetComponent<NpcAnimator>();
        if (animator == null)
        {
            if (body != null) Object.DestroyImmediate(body);
            return;
        }

        string fbxPath = FindFbxPath(model);
        List<AnimationClip> clips = string.IsNullOrEmpty(fbxPath)
            ? new List<AnimationClip>()
            : AssetDatabase.LoadAllAssetRepresentationsAtPath(fbxPath).OfType<AnimationClip>()
                .Where(clip => !clip.name.StartsWith("__preview__")).ToList();
        if (clips.Count == 0)
        {
            if (body != null) Object.DestroyImmediate(body);
            return;
        }

        LoopClips(fbxPath);
        AnimatorController controller = BuildController(model.name, clips);
        animator.runtimeAnimatorController = controller;
        animator.applyRootMotion = false;
        animator.cullingMode = AnimatorCullingMode.CullUpdateTransforms;

        if (body == null) body = root.AddComponent<NpcAnimator>();
        UiBuild.Set(body, "animator", animator);
    }

    private static string FindFbxPath(GameObject model)
    {
        foreach (MeshFilter filter in model.GetComponentsInChildren<MeshFilter>(true))
        {
            string path = AssetDatabase.GetAssetPath(filter.sharedMesh);
            if (path.EndsWith(".fbx", System.StringComparison.OrdinalIgnoreCase)) return path;
        }
        foreach (SkinnedMeshRenderer skinned in model.GetComponentsInChildren<SkinnedMeshRenderer>(true))
        {
            string path = AssetDatabase.GetAssetPath(skinned.sharedMesh);
            if (path.EndsWith(".fbx", System.StringComparison.OrdinalIgnoreCase)) return path;
        }
        return null;
    }

    private static void LoopClips(string fbxPath)
    {
        ModelImporter importer = AssetImporter.GetAtPath(fbxPath) as ModelImporter;
        if (importer == null) return;
        ModelImporterClipAnimation[] clipSettings = importer.clipAnimations.Length > 0 ? importer.clipAnimations : importer.defaultClipAnimations;
        bool changed = false;
        foreach (ModelImporterClipAnimation clip in clipSettings)
        {
            bool loop = !clip.name.ToLowerInvariant().Contains(DeathClip);
            if (clip.loopTime == loop) continue;
            clip.loopTime = loop;
            clip.loopPose = false;
            changed = true;
        }
        if (!changed && importer.clipAnimations.Length > 0) return;
        importer.clipAnimations = clipSettings;
        importer.animationType = ModelImporterAnimationType.Generic;
        importer.SaveAndReimport();
    }

    private static AnimatorController BuildController(string modelName, List<AnimationClip> clips)
    {
        if (!AssetDatabase.IsValidFolder(ControllerFolder)) EnsureFolder(ControllerFolder);
        string path = $"{ControllerFolder}/Npc{modelName}.controller";
        AnimatorController controller = AssetDatabase.LoadAssetAtPath<AnimatorController>(path);
        if (controller == null) controller = AnimatorController.CreateAnimatorControllerAtPath(path);

        EnsureParameter(controller, MovingParameter, AnimatorControllerParameterType.Bool);
        EnsureParameter(controller, CombatParameter, AnimatorControllerParameterType.Bool);
        EnsureParameter(controller, DeathParameter, AnimatorControllerParameterType.Trigger);

        AnimatorStateMachine machine = controller.layers[0].stateMachine;
        foreach (ChildAnimatorState child in machine.states.ToArray()) machine.RemoveState(child.state);
        foreach (AnimatorStateTransition transition in machine.anyStateTransitions.ToArray()) machine.RemoveAnyStateTransition(transition);

        AnimationClip idle = FindClip(clips, IdleClip) ?? clips[0];
        AnimationClip walk = FindClip(clips, WalkClip);
        AnimationClip attack = FindClip(clips, AttackClip);
        AnimationClip death = FindClip(clips, DeathClip);
        AnimatorState idleState = machine.AddState("Idle");
        idleState.motion = idle;
        machine.defaultState = idleState;
        AnimatorState walkState = null;
        if (walk != null)
        {
            walkState = machine.AddState("Walk");
            walkState.motion = walk;
            Switch(idleState, walkState, AnimatorConditionMode.If, MovingParameter);
            Switch(walkState, idleState, AnimatorConditionMode.IfNot, MovingParameter);
        }
        if (attack != null)
        {
            AnimatorState attackState = machine.AddState("Attack");
            attackState.motion = attack;
            Switch(idleState, attackState, AnimatorConditionMode.If, CombatParameter);
            Switch(attackState, idleState, AnimatorConditionMode.IfNot, CombatParameter);
            if (walkState != null) Switch(walkState, attackState, AnimatorConditionMode.If, CombatParameter);
        }
        if (death != null)
        {
            AnimatorState deathState = machine.AddState("Death");
            deathState.motion = death;
            AnimatorStateTransition toDeath = machine.AddAnyStateTransition(deathState);
            toDeath.hasExitTime = false;
            toDeath.duration = 0.1f;
            toDeath.canTransitionToSelf = false;
            toDeath.AddCondition(AnimatorConditionMode.If, 0f, DeathParameter);
        }
        EditorUtility.SetDirty(controller);
        return controller;
    }

    private static AnimationClip FindClip(List<AnimationClip> clips, string needle)
    {
        return clips.FirstOrDefault(clip => clip.name.ToLowerInvariant().Contains(needle));
    }

    private static void EnsureParameter(AnimatorController controller, string name, AnimatorControllerParameterType type)
    {
        if (controller.parameters.All(parameter => parameter.name != name)) controller.AddParameter(name, type);
    }

    private static void Switch(AnimatorState from, AnimatorState to, AnimatorConditionMode mode, string parameter)
    {
        AnimatorStateTransition transition = from.AddTransition(to);
        transition.hasExitTime = false;
        transition.duration = 0.2f;
        transition.AddCondition(mode, 0f, parameter);
    }

    public static string SnakeCase(string pascal)
    {
        StringBuilder builder = new StringBuilder(pascal.Length + 8);
        for (int index = 0; index < pascal.Length; index++)
        {
            char character = pascal[index];
            if (char.IsUpper(character) && index > 0) builder.Append('_');
            builder.Append(char.ToLowerInvariant(character));
        }
        return builder.ToString();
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
