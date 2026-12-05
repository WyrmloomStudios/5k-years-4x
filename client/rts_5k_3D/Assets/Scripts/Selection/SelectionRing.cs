using UnityEngine;

[RequireComponent(typeof(Selectable))]
public class SelectionRing : MonoBehaviour
{
    public enum Stance { Neutral, Friendly, Hostile }

    [Header("Appearance")]
    [SerializeField] private Color color = new Color(1f, 0.85f, 0.2f, 1f);
    [SerializeField] private Color friendlyColor = new Color(0.35f, 0.9f, 0.4f, 1f);
    [SerializeField] private Color hostileColor = new Color(0.95f, 0.3f, 0.25f, 1f);
    [SerializeField] private float lineWidth = 0.15f;
    [Range(8, 128)]
    [SerializeField] private int segments = 48;
    [SerializeField] private Material lineMaterial;

    [Header("Geometry")]
    [Tooltip("Ring radius in world units, used only when no Size From Renderer is assigned and the server pushes no per-instance radius. A server standoff (NPCs) or the renderer bounds both win over this.")]
    [SerializeField] private float standoffDistance = 1f;
    [Tooltip("Hard override. If > 0, used regardless of standoffDistance or bounds.")]
    [SerializeField] private float radiusOverride = 0f;
    [Tooltip("Drag a Renderer (typically a child MeshRenderer) to size the ring from its bounds. Used only when both standoffDistance and radiusOverride are 0.")]
    [SerializeField] private Renderer sizeFromRenderer;
    [Tooltip("Extra padding added to the auto-detected radius (bounds fallback only).")]
    [SerializeField] private float radiusPadding = 0.15f;
    [Tooltip("Lift above ground to avoid z-fighting.")]
    [SerializeField] private float yOffset = 0.02f;

    private Selectable selectable;
    private LineRenderer line;
    private float radius;
    private bool hasServerStandoff;
    private Stance stance = Stance.Neutral;

    public void SetStance(Stance newStance)
    {
        stance = newStance;
        ApplyColor();
    }

    public static Stance StanceFor(bool friendly) => friendly ? Stance.Friendly : Stance.Hostile;

    public static bool IsOwnAllianceTag(string allianceTag)
    {
        string ownTag = AuthManager.Instance?.AllianceTag;
        return !string.IsNullOrEmpty(allianceTag) && !string.IsNullOrEmpty(ownTag) && allianceTag == ownTag;
    }

    private Color CurrentColor
    {
        get
        {
            switch (stance)
            {
                case Stance.Friendly: return friendlyColor;
                case Stance.Hostile: return hostileColor;
                default: return color;
            }
        }
    }

    private void ApplyColor()
    {
        if (line == null) return;
        Color current = CurrentColor;
        line.startColor = current;
        line.endColor = current;
        if (lineMaterial == null && line.material != null) line.material.color = current;
    }

    private void Awake()
    {
        selectable = GetComponent<Selectable>();
        radius = ResolveRadius();
        BuildRing();
        SetVisible(false);
    }

    public void SetStandoffDistance(float distance)
    {
        if (distance <= 0f) return;
        standoffDistance = distance;
        hasServerStandoff = true;
        radius = ResolveRadius();
        WriteRingPositions();
    }

    private void OnValidate()
    {
        if (!Application.isPlaying || line == null) return;
        line.startWidth = lineWidth;
        line.endWidth = lineWidth;
        line.transform.localPosition = new Vector3(0f, yOffset, 0f);
        radius = ResolveRadius();
        WriteRingPositions();
        ApplyColor();
    }

    private void OnEnable()
    {
        if (SelectionManager.Instance != null)
        {
            SelectionManager.Instance.OnSelectionChanged += HandleSelectionChanged;
            SelectionManager.Instance.OnHoverPreviewChanged += HandleHoverPreviewChanged;
        }

        if (selectable != null && selectable.IsSelected)
            SetVisible(true);
    }

    private void OnDisable()
    {
        if (SelectionManager.Instance != null)
        {
            SelectionManager.Instance.OnSelectionChanged -= HandleSelectionChanged;
            SelectionManager.Instance.OnHoverPreviewChanged -= HandleHoverPreviewChanged;
        }
    }

    private void HandleSelectionChanged(Selectable current) => RefreshVisibility();
    private void HandleHoverPreviewChanged(Selectable hover) => RefreshVisibility();

    private void RefreshVisibility()
    {
        var sm = SelectionManager.Instance;
        bool active =
            (selectable != null && selectable.IsSelected) ||
            (sm != null && sm.HoverPreview == selectable);
        SetVisible(active);
    }

    private void SetVisible(bool visible)
    {
        if (line != null) line.enabled = visible;
    }

    private float ResolveRadius()
    {
        if (radiusOverride > 0f) return radiusOverride;
        if (hasServerStandoff) return ToLocalRadius(standoffDistance);
        if (sizeFromRenderer != null) return ComputeAutoRadius();
        if (standoffDistance > 0f) return ToLocalRadius(standoffDistance);
        return ComputeAutoRadius();
    }

    private float ToLocalRadius(float worldRadius)
    {
        Vector3 scale = transform.lossyScale;
        float scaleXZ = Mathf.Max(Mathf.Abs(scale.x), Mathf.Abs(scale.z));
        if (scaleXZ < 0.0001f) return worldRadius;
        return worldRadius / scaleXZ;
    }

    private float ComputeAutoRadius()
    {
        Bounds? worldBounds = null;
        if (sizeFromRenderer != null) worldBounds = sizeFromRenderer.bounds;
        else
        {
            var col = GetComponent<Collider>();
            if (col != null) worldBounds = col.bounds;
        }

        if (!worldBounds.HasValue) return 1f;

        var extents = worldBounds.Value.extents;
        float worldRadius = Mathf.Max(extents.x, extents.z);

        var scale = transform.lossyScale;
        float scaleXZ = Mathf.Max(Mathf.Abs(scale.x), Mathf.Abs(scale.z));
        if (scaleXZ < 0.0001f) scaleXZ = 1f;

        return (worldRadius / scaleXZ) + radiusPadding;
    }

    private void BuildRing()
    {
        var go = new GameObject("SelectionRing");
        go.transform.SetParent(transform, false);
        go.transform.localPosition = new Vector3(0f, yOffset, 0f);
        go.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);

        line = go.AddComponent<LineRenderer>();
        line.useWorldSpace = false;
        line.loop = true;
        line.startWidth = lineWidth;
        line.endWidth = lineWidth;
        line.positionCount = segments;
        line.startColor = CurrentColor;
        line.endColor = CurrentColor;
        line.alignment = LineAlignment.TransformZ;
        line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        line.receiveShadows = false;

        if (lineMaterial != null)
        {
            line.material = lineMaterial;
        }
        else
        {
            var shader =
                Shader.Find("Sprites/Default") ??
                Shader.Find("Universal Render Pipeline/Unlit") ??
                Shader.Find("Unlit/Color");
            if (shader != null)
                line.material = new Material(shader) { color = CurrentColor };
        }

        WriteRingPositions();
    }

    private void WriteRingPositions()
    {
        if (line == null) return;
        line.positionCount = segments;
        for (int i = 0; i < segments; i++)
        {
            float t = (i / (float)segments) * Mathf.PI * 2f;
            line.SetPosition(i, new Vector3(Mathf.Cos(t) * radius, Mathf.Sin(t) * radius, 0f));
        }
    }
}
