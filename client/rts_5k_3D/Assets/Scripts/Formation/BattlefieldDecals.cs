using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;

public class BattlefieldDecals : MonoBehaviour
{
    public static BattlefieldDecals Instance { get; private set; }

    [Header("Look")]
    [SerializeField] private Color bloodColor = new Color(0.42f, 0.03f, 0.03f, 0.75f);
    [Tooltip("World-space diameter of the pool left under a fallen troop.")]
    [SerializeField] private float poolSize = 0.9f;
    [Tooltip("World-space diameter of the spatter left when a troop takes a hit.")]
    [SerializeField] private float spatterSize = 0.35f;
    [SerializeField] private float groundLift = 0.04f;

    [Header("Lifetime")]
    [Tooltip("Seconds a local stain stays at full strength before it starts to fade.")]
    [SerializeField] private float holdSeconds = 90f;
    [Tooltip("Seconds the fade takes once it starts.")]
    [SerializeField] private float fadeSeconds = 30f;
    [Tooltip("Hard cap on local fading stains; the oldest is recycled past it.")]
    [SerializeField] private int maxLocalDecals = 300;
    [Tooltip("Hard cap on server-owned stains drawn as instances; the oldest go first.")]
    [SerializeField] private int maxTaggedDecals = 4000;
    [Tooltip("Stains further than this from the camera are not drawn.")]
    [SerializeField] private float drawRadius = 140f;

    private const int VariantCount = 4;
    private const int TextureSize = 128;
    private const int InstancesPerDraw = 1023;
    private const float CameraMoveRebuild = 10f;

    private class Decal
    {
        public GameObject gameObject;
        public MeshRenderer renderer;
        public float bornAt;
    }

    private struct Stain
    {
        public int tag;
        public int variant;
        public Matrix4x4 matrix;
        public Vector3 position;
    }

    private readonly List<Decal> live = new List<Decal>();
    private readonly Stack<Decal> free = new Stack<Decal>();
    private readonly List<Stain> stains = new List<Stain>();
    private readonly Matrix4x4[][] visibleByVariant = new Matrix4x4[VariantCount][];
    private readonly int[] visibleCountByVariant = new int[VariantCount];
    private readonly Bounds[] boundsByVariant = new Bounds[VariantCount];
    private bool stainsDirty;
    private Vector3 lastCullCenter = new Vector3(float.NaN, 0f, 0f);
    private Material[] materials;
    private Texture2D[] textures;
    private Mesh quad;
    private MaterialPropertyBlock block;
    private static readonly int ColorId = Shader.PropertyToID("_Color");
    private static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");

    public static BattlefieldDecals Ensure(Scene? scene = null)
    {
        if (Instance != null) return Instance;
        GameObject holder = new GameObject("BattlefieldDecals");
        if (scene.HasValue && scene.Value.IsValid() && scene.Value.isLoaded)
            SceneManager.MoveGameObjectToScene(holder, scene.Value);
        Instance = holder.AddComponent<BattlefieldDecals>();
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
        block = new MaterialPropertyBlock();
        quad = BuildQuad();
        materials = new Material[VariantCount];
        textures = new Texture2D[VariantCount];
        for (int variant = 0; variant < VariantCount; variant++)
        {
            textures[variant] = BuildSplatTexture(variant * 7919 + 17);
            materials[variant] = BuildMaterial(textures[variant]);
            visibleByVariant[variant] = new Matrix4x4[0];
        }
    }

    private static bool RemainsEnabled => CorpseField.Ensure().BodiesEnabled;

    public void ClearAll()
    {
        for (int index = live.Count - 1; index >= 0; index--) Retire(index);
        if (stains.Count > 0)
        {
            stains.Clear();
            stainsDirty = true;
        }
    }

    public void Pool(Vector3 worldPosition) => SpawnLocal(worldPosition, poolSize);

    public void Spatter(Vector3 worldPosition) => SpawnLocal(worldPosition, spatterSize);

    public void PoolTagged(int tag, Vector3 worldPosition, System.Random random)
    {
        if (tag == 0 || materials == null || !RemainsEnabled) return;
        float groundY = WorldMapManager.Instance != null ? WorldMapManager.Instance.GroundY : worldPosition.y;
        float scale = poolSize * Mathf.Lerp(0.75f, 1.35f, (float)random.NextDouble());
        Vector3 position = new Vector3(worldPosition.x, groundY + groundLift, worldPosition.z);
        Quaternion rotation = Quaternion.Euler(90f, (float)random.NextDouble() * 360f, 0f);
        stains.Add(new Stain
        {
            tag = tag,
            variant = random.Next(0, VariantCount),
            matrix = Matrix4x4.TRS(position, rotation, new Vector3(scale, scale, 1f)),
            position = position,
        });
        while (stains.Count > maxTaggedDecals) stains.RemoveAt(0);
        stainsDirty = true;
    }

    public void RemoveTag(int tag)
    {
        if (tag == 0) return;
        int removed = stains.RemoveAll(stain => stain.tag == tag);
        if (removed > 0) stainsDirty = true;
    }

    public void ClearLocalInRect(Rect rect)
    {
        for (int index = live.Count - 1; index >= 0; index--)
        {
            Vector3 position = live[index].gameObject.transform.position;
            if (rect.Contains(new Vector2(position.x, position.z))) Retire(index);
        }
    }

    private void Retire(int index)
    {
        Decal decal = live[index];
        decal.gameObject.SetActive(false);
        live.RemoveAt(index);
        free.Push(decal);
    }

    private void SpawnLocal(Vector3 worldPosition, float size)
    {
        if (materials == null || !RemainsEnabled) return;
        Decal decal = free.Count > 0 ? free.Pop() : null;
        if (decal == null && live.Count >= maxLocalDecals)
        {
            decal = live[0];
            live.RemoveAt(0);
        }
        if (decal == null) decal = Create();

        float groundY = WorldMapManager.Instance != null ? WorldMapManager.Instance.GroundY : worldPosition.y;
        decal.gameObject.transform.position = new Vector3(worldPosition.x, groundY + groundLift, worldPosition.z);
        decal.gameObject.transform.rotation = Quaternion.Euler(90f, Random.Range(0f, 360f), 0f);
        float scale = size * Random.Range(0.75f, 1.35f);
        decal.gameObject.transform.localScale = new Vector3(scale, scale, 1f);
        decal.renderer.sharedMaterial = materials[Random.Range(0, materials.Length)];
        decal.bornAt = Time.time;
        ApplyAlpha(decal, 1f);
        decal.gameObject.SetActive(true);
        live.Add(decal);
    }

    private Decal Create()
    {
        GameObject holder = new GameObject("Blood");
        holder.transform.SetParent(transform, false);
        MeshFilter filter = holder.AddComponent<MeshFilter>();
        filter.sharedMesh = quad;
        MeshRenderer meshRenderer = holder.AddComponent<MeshRenderer>();
        meshRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        meshRenderer.receiveShadows = false;
        return new Decal { gameObject = holder, renderer = meshRenderer };
    }

    private void Update()
    {
        FadeLocal();
        DrawTagged();
    }

    private void FadeLocal()
    {
        float now = Time.time;
        for (int index = live.Count - 1; index >= 0; index--)
        {
            Decal decal = live[index];
            float age = now - decal.bornAt;
            if (age <= holdSeconds) continue;
            float fade = 1f - Mathf.Clamp01((age - holdSeconds) / Mathf.Max(0.01f, fadeSeconds));
            if (fade <= 0f)
            {
                Retire(index);
                continue;
            }
            ApplyAlpha(decal, fade);
        }
    }

    private void DrawTagged()
    {
        if (stains.Count == 0 && !stainsDirty) return;
        Camera camera = Camera.main;
        Vector3 center = camera != null ? camera.transform.position : Vector3.zero;
        bool cameraMoved = float.IsNaN(lastCullCenter.x) || (center - lastCullCenter).sqrMagnitude > CameraMoveRebuild * CameraMoveRebuild;
        if (stainsDirty || cameraMoved) RebuildVisible(center);

        for (int variant = 0; variant < VariantCount; variant++)
        {
            int count = visibleCountByVariant[variant];
            if (count == 0) continue;
            RenderParams renderParams = new RenderParams(materials[variant])
            {
                worldBounds = boundsByVariant[variant],
                shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off,
                receiveShadows = false,
                lightProbeUsage = UnityEngine.Rendering.LightProbeUsage.Off,
                layer = gameObject.layer,
            };
            for (int start = 0; start < count; start += InstancesPerDraw)
            {
                int chunk = Mathf.Min(InstancesPerDraw, count - start);
                Graphics.RenderMeshInstanced(renderParams, quad, 0, visibleByVariant[variant], chunk, start);
            }
        }
    }

    private void RebuildVisible(Vector3 center)
    {
        float radius = drawRadius + CameraMoveRebuild;
        float radiusSquared = radius * radius;
        for (int variant = 0; variant < VariantCount; variant++)
        {
            if (visibleByVariant[variant].Length < stains.Count)
                visibleByVariant[variant] = new Matrix4x4[Mathf.Max(stains.Count, visibleByVariant[variant].Length * 2)];
            visibleCountByVariant[variant] = 0;
            boundsByVariant[variant] = new Bounds(center, Vector3.zero);
        }
        bool[] hasBounds = new bool[VariantCount];
        foreach (Stain stain in stains)
        {
            float dx = stain.position.x - center.x;
            float dz = stain.position.z - center.z;
            if (dx * dx + dz * dz > radiusSquared) continue;
            int count = visibleCountByVariant[stain.variant]++;
            visibleByVariant[stain.variant][count] = stain.matrix;
            if (!hasBounds[stain.variant])
            {
                boundsByVariant[stain.variant] = new Bounds(stain.position, Vector3.one * 2f);
                hasBounds[stain.variant] = true;
            }
            else boundsByVariant[stain.variant].Encapsulate(stain.position);
        }
        stainsDirty = false;
        lastCullCenter = center;
    }

    private void ApplyAlpha(Decal decal, float alpha)
    {
        Color tint = bloodColor;
        tint.a *= alpha;
        block.SetColor(ColorId, tint);
        block.SetColor(BaseColorId, tint);
        decal.renderer.SetPropertyBlock(block);
    }

    private static Mesh BuildQuad()
    {
        Mesh mesh = new Mesh { name = "BloodQuad" };
        mesh.vertices = new[]
        {
            new Vector3(-0.5f, -0.5f, 0f), new Vector3(0.5f, -0.5f, 0f),
            new Vector3(0.5f, 0.5f, 0f), new Vector3(-0.5f, 0.5f, 0f),
        };
        mesh.uv = new[] { new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(1f, 1f), new Vector2(0f, 1f) };
        mesh.triangles = new[] { 0, 2, 1, 0, 3, 2 };
        mesh.RecalculateNormals();
        mesh.RecalculateBounds();
        return mesh;
    }

    private Material BuildMaterial(Texture2D texture)
    {
        Shader shader = Shader.Find("Universal Render Pipeline/Unlit");
        Material material;
        if (shader != null)
        {
            material = new Material(shader);
            material.SetFloat("_Surface", 1f);
            material.SetFloat("_Blend", 0f);
            material.SetFloat("_ZWrite", 0f);
            material.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
            material.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            material.SetFloat("_Cull", (float)UnityEngine.Rendering.CullMode.Off);
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent - 10;
        }
        else
        {
            material = new Material(Shader.Find("Sprites/Default"));
        }
        material.mainTexture = texture;
        material.color = bloodColor;
        material.enableInstancing = true;
        return material;
    }

    private static Texture2D BuildSplatTexture(int seed)
    {
        System.Random random = new System.Random(seed);
        Texture2D texture = new Texture2D(TextureSize, TextureSize, TextureFormat.RGBA32, true)
        {
            name = $"BloodSplat{seed}",
            wrapMode = TextureWrapMode.Clamp,
            filterMode = FilterMode.Bilinear,
        };
        int blobCount = 6 + random.Next(0, 6);
        Vector2[] centers = new Vector2[blobCount];
        float[] radii = new float[blobCount];
        for (int blob = 0; blob < blobCount; blob++)
        {
            float angle = (float)random.NextDouble() * Mathf.PI * 2f;
            float distance = blob == 0 ? 0f : (float)random.NextDouble() * 0.28f;
            centers[blob] = new Vector2(0.5f + Mathf.Cos(angle) * distance, 0.5f + Mathf.Sin(angle) * distance);
            radii[blob] = blob == 0 ? 0.22f : 0.05f + (float)random.NextDouble() * 0.12f;
        }
        Color32[] pixels = new Color32[TextureSize * TextureSize];
        for (int y = 0; y < TextureSize; y++)
        {
            for (int x = 0; x < TextureSize; x++)
            {
                Vector2 point = new Vector2((x + 0.5f) / TextureSize, (y + 0.5f) / TextureSize);
                float coverage = 0f;
                for (int blob = 0; blob < blobCount; blob++)
                {
                    float wobble = 1f + 0.18f * Mathf.Sin(point.x * 37f + blob) * Mathf.Cos(point.y * 29f - blob);
                    float distance = Vector2.Distance(point, centers[blob]) / (radii[blob] * wobble);
                    coverage = Mathf.Max(coverage, 1f - distance);
                }
                float alpha = Mathf.Clamp01(coverage * 3f);
                float darken = 0.75f + 0.25f * Mathf.Clamp01(coverage * 1.5f);
                byte value = (byte)Mathf.RoundToInt(255f * darken);
                pixels[y * TextureSize + x] = new Color32(value, value, value, (byte)Mathf.RoundToInt(255f * alpha));
            }
        }
        texture.SetPixels32(pixels);
        texture.Apply(true, true);
        return texture;
    }

    private void OnDestroy()
    {
        if (materials != null) foreach (Material material in materials) if (material != null) Destroy(material);
        if (textures != null) foreach (Texture2D texture in textures) if (texture != null) Destroy(texture);
        if (quad != null) Destroy(quad);
        if (Instance == this) Instance = null;
    }
}
