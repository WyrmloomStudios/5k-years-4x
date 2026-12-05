using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;

public class CorpseField : MonoBehaviour
{
    public static CorpseField Instance { get; private set; }

    [Tooltip("Master switch for battlefield remains. Off: no bodies or blood are placed or drawn, and fallen troop models vanish after their death animation.")]
    [SerializeField] private bool bodiesEnabled = false;

    public bool BodiesEnabled
    {
        get => bodiesEnabled;
        set
        {
            if (bodiesEnabled == value) return;
            bodiesEnabled = value;
            if (!value)
            {
                bodies.Clear();
                bodiesDirty = true;
                BattlefieldDecals.Instance?.ClearAll();
            }
            else
            {
                BattlefieldManager.Instance?.RepaintAll();
            }
        }
    }

    [Tooltip("Seconds a locally dropped body stays before it is removed; server-owned bodies live until their cell changes.")]
    [SerializeField] private float corpseSeconds = 300f;
    [Tooltip("Hard cap on bodies across the whole map; local bodies are evicted before server-owned ones, oldest first.")]
    [SerializeField] private int maxBodies = 1000;
    [Tooltip("Bodies further than this from the camera are not submitted for drawing.")]
    [SerializeField] private float drawRadius = 140f;
    [Tooltip("Multiplier on every body's size, on top of its troop scale.")]
    [SerializeField] private float bodyScale = 3f;
    [Tooltip("Sink bodies this far into the ground so they read as lying in the dirt.")]
    [SerializeField] private float sink = -0.1f;
    [Tooltip("Animator state sampled at its end to bake each troop prefab's death pose.")]
    [SerializeField] private string deathStateName = "Death";

    private const int InstancesPerDraw = 1023;
    private const float CameraMoveRebuild = 10f;

    private class PosePart
    {
        public Mesh mesh;
        public Material[] materials;
        public Matrix4x4 local;
    }

    private class Pose
    {
        public readonly List<PosePart> parts = new List<PosePart>();
        public readonly List<Mesh> ownedMeshes = new List<Mesh>();
        public float lowestY;
    }

    private class Body
    {
        public Pose pose;
        public Matrix4x4 matrix;
        public Vector3 position;
        public float bornAt;
        public int tag;
    }

    private class Batch
    {
        public Mesh mesh;
        public int subMesh;
        public Material material;
        public readonly List<Matrix4x4> all = new List<Matrix4x4>();
        public readonly List<Vector3> positions = new List<Vector3>();
        public Matrix4x4[] visible = new Matrix4x4[0];
        public int visibleCount;
        public Bounds bounds;
    }

    private readonly Dictionary<GameObject, Pose> poseByPrefab = new Dictionary<GameObject, Pose>();
    private readonly Dictionary<Material, Material> instancedMaterials = new Dictionary<Material, Material>();
    private readonly List<Body> bodies = new List<Body>();
    private readonly Dictionary<(Mesh mesh, int subMesh, Material material), Batch> batches = new();
    private readonly List<Batch> batchList = new List<Batch>();
    private bool bodiesDirty;
    private Vector3 lastCullCenter = new Vector3(float.NaN, 0f, 0f);
    private int nextTag = 1;

    public int BodyCount => bodies.Count;

    public int NextTag() => nextTag++;

    public static CorpseField Ensure(Scene? scene = null)
    {
        if (Instance != null) return Instance;
        GameObject holder = new GameObject("CorpseField");
        if (scene.HasValue && scene.Value.IsValid() && scene.Value.isLoaded)
            SceneManager.MoveGameObjectToScene(holder, scene.Value);
        Instance = holder.AddComponent<CorpseField>();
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
    }

    public void Retire(GameObject body, GameObject prefab, float afterSeconds)
    {
        if (body == null) return;
        StartCoroutine(RetireAfter(body, prefab, afterSeconds));
    }

    private IEnumerator RetireAfter(GameObject body, GameObject prefab, float afterSeconds)
    {
        if (afterSeconds > 0f) yield return new WaitForSeconds(afterSeconds);
        if (body == null) yield break;
        if (bodiesEnabled) Drop(prefab, body.transform.position, body.transform.rotation, body.transform.lossyScale);
        Destroy(body);
    }

    private static float LowestPoint(Pose pose)
    {
        float lowest = float.MaxValue;
        foreach (PosePart part in pose.parts)
        {
            Bounds bounds = part.mesh.bounds;
            Vector3 min = bounds.min;
            Vector3 max = bounds.max;
            for (int corner = 0; corner < 8; corner++)
            {
                Vector3 local = new Vector3(
                    (corner & 1) == 0 ? min.x : max.x,
                    (corner & 2) == 0 ? min.y : max.y,
                    (corner & 4) == 0 ? min.z : max.z);
                float y = part.local.MultiplyPoint3x4(local).y;
                if (y < lowest) lowest = y;
            }
        }
        return lowest < float.MaxValue ? lowest : 0f;
    }

    public void Drop(GameObject prefab, Vector3 position, Quaternion rotation, Vector3 scale, int tag = 0)
    {
        if (!bodiesEnabled) return;
        Pose pose = PoseFor(prefab);
        if (pose == null) return;
        scale *= bodyScale;
        float groundY = WorldMapManager.Instance != null ? WorldMapManager.Instance.GroundY : position.y;
        Vector3 sunk = new Vector3(position.x, groundY - pose.lowestY * scale.y - sink, position.z);
        bodies.Add(new Body
        {
            pose = pose,
            matrix = Matrix4x4.TRS(sunk, rotation, scale),
            position = sunk,
            bornAt = Time.time,
            tag = tag,
        });
        EnforceCap();
        bodiesDirty = true;
    }

    private float lastEvictionLog = -100f;

    private void EnforceCap()
    {
        int evictedTagged = 0;
        while (bodies.Count > maxBodies)
        {
            int victim = -1;
            for (int index = 0; index < bodies.Count; index++)
            {
                if (bodies[index].tag == 0) { victim = index; break; }
            }
            if (victim < 0) { victim = 0; evictedTagged++; }
            bodies.RemoveAt(victim);
        }
        if (evictedTagged > 0 && Time.time - lastEvictionLog > 1f)
        {
            lastEvictionLog = Time.time;
            Debug.Log($"[CorpseField] cap {maxBodies} reached; evicted {evictedTagged} server-owned bod(ies)");
        }
    }

    public int CountTag(int tag)
    {
        int count = 0;
        foreach (Body body in bodies) if (body.tag == tag) count++;
        return count;
    }

    public void RemoveTag(int tag)
    {
        if (tag == 0) return;
        int removed = bodies.RemoveAll(body => body.tag == tag);
        if (removed > 0) bodiesDirty = true;
    }

    private void OnDisable()
    {
        if (bodies.Count > 0) Debug.Log($"[CorpseField] disabled with {bodies.Count} bodies ({name} in scene {gameObject.scene.name})");
    }

    public void ClearLocalInRect(Rect rect)
    {
        int removed = 0;
        for (int index = bodies.Count - 1; index >= 0; index--)
        {
            Body body = bodies[index];
            if (body.tag != 0) continue;
            if (!rect.Contains(new Vector2(body.position.x, body.position.z))) continue;
            bodies.RemoveAt(index);
            removed++;
        }
        if (removed > 0) bodiesDirty = true;
    }

    private Pose PoseFor(GameObject prefab)
    {
        CorpseSettings settings = CorpseSettings.Load();
        GameObject source = prefab;
        if (settings != null && settings.corpsePrefab != null && (settings.useForAllTypes || prefab == null))
            source = settings.corpsePrefab;
        if (source == null) return null;
        if (poseByPrefab.TryGetValue(source, out Pose cached)) return cached;
        Pose pose = BakePose(source, settings);
        if (pose == null && settings != null && settings.corpsePrefab != null && source != settings.corpsePrefab)
        {
            if (!poseByPrefab.TryGetValue(settings.corpsePrefab, out pose))
            {
                pose = BakePose(settings.corpsePrefab, settings);
                poseByPrefab[settings.corpsePrefab] = pose;
            }
        }
        poseByPrefab[source] = pose;
        return pose;
    }

    private static bool PoseFromClip(GameObject sample, AnimationClip clip)
    {
        if (clip == null) return false;
        Transform[] before = sample.GetComponentsInChildren<Transform>();
        Quaternion[] rotations = new Quaternion[before.Length];
        for (int index = 0; index < before.Length; index++) rotations[index] = before[index].localRotation;
        clip.SampleAnimation(sample, clip.length);
        for (int index = 0; index < before.Length; index++)
            if (before[index].localRotation != rotations[index]) return true;
        return false;
    }

    private Pose BakePose(GameObject prefab, CorpseSettings settings)
    {
        GameObject sample = Instantiate(prefab);
        sample.transform.position = Vector3.zero;
        sample.transform.rotation = Quaternion.identity;
        sample.transform.localScale = Vector3.one;
        Animator animator = sample.GetComponentInChildren<Animator>();
        bool posed = false;
        if (animator != null)
        {
            int stateHash = Animator.StringToHash(deathStateName);
            if (animator.HasState(0, stateHash))
            {
                animator.Play(stateHash, 0, 1f);
                animator.Update(0f);
                posed = true;
            }
            animator.enabled = false;
        }
        if (!posed && settings != null) posed = PoseFromClip(sample, settings.deathClip);
        if (!posed)
        {
            Debug.LogWarning($"[CorpseField] {prefab.name} could not be posed: no death clip fits its rig and no '{deathStateName}' state. Run Tools/5KYears/Install Corpse Settings.");
            if (settings != null && settings.corpsePrefab != null && prefab != settings.corpsePrefab)
            {
                Destroy(sample);
                return null;
            }
        }

        Pose pose = new Pose();
        foreach (SkinnedMeshRenderer skinned in sample.GetComponentsInChildren<SkinnedMeshRenderer>())
        {
            if (skinned.sharedMesh == null) continue;
            Mesh baked = new Mesh { name = $"{prefab.name}Corpse" };
            skinned.BakeMesh(baked, true);
            pose.ownedMeshes.Add(baked);
            pose.parts.Add(new PosePart
            {
                mesh = baked,
                materials = InstancedCopies(skinned.sharedMaterials),
                local = Matrix4x4.TRS(skinned.transform.position, skinned.transform.rotation, Vector3.one),
            });
        }
        foreach (MeshFilter filter in sample.GetComponentsInChildren<MeshFilter>())
        {
            MeshRenderer source = filter.GetComponent<MeshRenderer>();
            if (filter.sharedMesh == null || source == null) continue;
            pose.parts.Add(new PosePart
            {
                mesh = filter.sharedMesh,
                materials = InstancedCopies(source.sharedMaterials),
                local = Matrix4x4.TRS(filter.transform.position, filter.transform.rotation, filter.transform.lossyScale),
            });
        }
        Destroy(sample);
        if (pose.parts.Count == 0) return null;
        pose.lowestY = LowestPoint(pose);
        return pose;
    }

    private Material[] InstancedCopies(Material[] sources)
    {
        Material[] copies = new Material[sources.Length];
        for (int index = 0; index < sources.Length; index++)
        {
            Material source = sources[index];
            if (source == null) continue;
            if (!instancedMaterials.TryGetValue(source, out Material copy))
            {
                copy = new Material(source) { enableInstancing = true };
                instancedMaterials[source] = copy;
            }
            copies[index] = copy;
        }
        return copies;
    }

    private void ExpireLocal()
    {
        float now = Time.time;
        int removed = 0;
        for (int index = bodies.Count - 1; index >= 0; index--)
        {
            Body body = bodies[index];
            if (body.tag != 0 || now - body.bornAt <= corpseSeconds) continue;
            bodies.RemoveAt(index);
            removed++;
        }
        if (removed > 0) bodiesDirty = true;
    }

    private void RebuildBatches()
    {
        foreach (Batch batch in batchList)
        {
            batch.all.Clear();
            batch.positions.Clear();
        }
        foreach (Body body in bodies)
        {
            foreach (PosePart part in body.pose.parts)
            {
                Matrix4x4 world = body.matrix * part.local;
                int subMeshCount = part.mesh.subMeshCount;
                for (int subMesh = 0; subMesh < subMeshCount; subMesh++)
                {
                    Material material = subMesh < part.materials.Length ? part.materials[subMesh] : part.materials[part.materials.Length - 1];
                    if (material == null) continue;
                    (Mesh, int, Material) key = (part.mesh, subMesh, material);
                    if (!batches.TryGetValue(key, out Batch batch))
                    {
                        batch = new Batch { mesh = part.mesh, subMesh = subMesh, material = material };
                        batches[key] = batch;
                        batchList.Add(batch);
                    }
                    batch.all.Add(world);
                    batch.positions.Add(body.position);
                }
            }
        }
        bodiesDirty = false;
    }

    private void RebuildVisible(Vector3 center)
    {
        float radius = drawRadius + CameraMoveRebuild;
        float radiusSquared = radius * radius;
        foreach (Batch batch in batchList)
        {
            if (batch.visible.Length < batch.all.Count) batch.visible = new Matrix4x4[Mathf.Max(batch.all.Count, batch.visible.Length * 2)];
            int count = 0;
            Bounds bounds = new Bounds(center, Vector3.zero);
            bool hasBounds = false;
            for (int index = 0; index < batch.all.Count; index++)
            {
                Vector3 position = batch.positions[index];
                float dx = position.x - center.x;
                float dz = position.z - center.z;
                if (dx * dx + dz * dz > radiusSquared) continue;
                batch.visible[count++] = batch.all[index];
                if (!hasBounds) { bounds = new Bounds(position, Vector3.one * 4f); hasBounds = true; }
                else bounds.Encapsulate(position);
            }
            batch.visibleCount = count;
            bounds.Expand(4f);
            batch.bounds = bounds;
        }
        lastCullCenter = center;
    }

    private bool lastBodiesEnabled;

    private void Update()
    {
        if (bodiesEnabled != lastBodiesEnabled)
        {
            bool enabledNow = bodiesEnabled;
            bodiesEnabled = lastBodiesEnabled;
            BodiesEnabled = enabledNow;
            lastBodiesEnabled = enabledNow;
        }
        if (!bodiesEnabled) return;
        ExpireLocal();
        if (bodies.Count == 0 && !bodiesDirty) return;

        Camera camera = Camera.main;
        Vector3 center = camera != null ? camera.transform.position : Vector3.zero;
        bool cameraMoved = float.IsNaN(lastCullCenter.x) || (center - lastCullCenter).sqrMagnitude > CameraMoveRebuild * CameraMoveRebuild;
        bool rebuilt = bodiesDirty;
        if (rebuilt) RebuildBatches();
        if (rebuilt || cameraMoved) RebuildVisible(center);

        foreach (Batch batch in batchList)
        {
            if (batch.visibleCount == 0) continue;
            RenderParams renderParams = new RenderParams(batch.material)
            {
                worldBounds = batch.bounds,
                shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off,
                receiveShadows = true,
                lightProbeUsage = UnityEngine.Rendering.LightProbeUsage.Off,
                layer = gameObject.layer,
            };
            for (int start = 0; start < batch.visibleCount; start += InstancesPerDraw)
            {
                int count = Mathf.Min(InstancesPerDraw, batch.visibleCount - start);
                Graphics.RenderMeshInstanced(renderParams, batch.mesh, batch.subMesh, batch.visible, count, start);
            }
        }
    }

    private void OnDestroy()
    {
        foreach (Pose pose in poseByPrefab.Values)
            foreach (Mesh mesh in pose.ownedMeshes) Destroy(mesh);
        foreach (Material material in instancedMaterials.Values) Destroy(material);
        poseByPrefab.Clear();
        instancedMaterials.Clear();
        bodies.Clear();
        if (Instance == this) Instance = null;
    }
}
