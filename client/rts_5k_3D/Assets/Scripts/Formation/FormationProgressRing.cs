using UnityEngine;

[RequireComponent(typeof(MarchMarker))]
public class FormationProgressRing : MonoBehaviour
{
    private const int Segments = 96;
    private const float RadiusOfSelection = 0.78f;
    private const float WidthOfRadius = 0.07f;
    private const float GroundLift = 0.05f;
    private const float PulseSeconds = 0.6f;
    private const float PulseGrowth = 0.35f;

    private static readonly Color FormingColor = new Color(1f, 0.8f, 0.32f, 0.95f);
    private static readonly Color BreakingColor = new Color(0.82f, 0.9f, 1f, 0.9f);
    private static readonly Color TrackColor = new Color(1f, 1f, 1f, 0.16f);

    private MarchMarker marker;
    private LineRenderer track;
    private LineRenderer fill;
    private Material material;
    private readonly Vector3[] points = new Vector3[Segments + 1];
    private string lastPhase = FormationState.None;
    private float pulseStartedAt = -100f;

    private void Awake()
    {
        marker = GetComponent<MarchMarker>();
        material = new Material(Shader.Find("Sprites/Default"));
        track = CreateLine("FormationTrack", true);
        fill = CreateLine("FormationProgress", false);
        SetVisible(false);
    }

    private LineRenderer CreateLine(string name, bool loop)
    {
        GameObject holder = new GameObject(name);
        holder.transform.SetParent(transform, false);
        LineRenderer line = holder.AddComponent<LineRenderer>();
        line.useWorldSpace = true;
        line.loop = loop;
        line.alignment = LineAlignment.TransformZ;
        line.numCapVertices = 4;
        line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        line.receiveShadows = false;
        line.sharedMaterial = material;
        return line;
    }

    private void SetVisible(bool visible)
    {
        if (track.enabled != visible) track.enabled = visible;
        if (fill.enabled != visible) fill.enabled = visible;
    }

    private void LateUpdate()
    {
        if (marker == null || !marker.IsOwnMarch)
        {
            SetVisible(false);
            return;
        }

        FormationState state = marker.FormationState;
        System.DateTime now = ServerClock.UtcNow;
        string phase = state.PhaseAt(now);
        if (phase == FormationState.Formed && lastPhase == FormationState.Forming) pulseStartedAt = Time.time;
        lastPhase = phase;

        float radius = Mathf.Max(0.3f, marker.Data != null ? marker.Data.standoffRadius : 1f) * RadiusOfSelection;
        float pulseAge = Time.time - pulseStartedAt;
        bool transitioning = phase == FormationState.Forming || phase == FormationState.Unforming;
        bool pulsing = pulseAge < PulseSeconds;
        if (!transitioning && !pulsing)
        {
            SetVisible(false);
            return;
        }
        SetVisible(true);

        WorldMapManager map = WorldMapManager.Instance;
        float groundY = (map != null ? map.GroundY : transform.position.y) + GroundLift;
        Vector3 center = new Vector3(transform.position.x, groundY, transform.position.z);
        Quaternion flat = Quaternion.Euler(90f, 0f, 0f);
        track.transform.rotation = flat;
        fill.transform.rotation = flat;

        if (pulsing)
        {
            float growth = pulseAge / PulseSeconds;
            float pulseRadius = radius * (1f + PulseGrowth * growth);
            Color pulseColor = FormingColor;
            pulseColor.a *= 1f - growth;
            DrawArc(track, center, pulseRadius, 1f, pulseColor, radius * WidthOfRadius * (1f + growth));
            fill.enabled = false;
            return;
        }

        float total = 1f;
        if (FormationRules.TryGet(state.Key, out FormationRule rule))
            total = phase == FormationState.Forming ? rule.FormSeconds : rule.UnformSeconds;
        float progress = 1f - Mathf.Clamp01(state.SecondsLeftAt(now) / Mathf.Max(0.01f, total));
        float width = radius * WidthOfRadius;
        DrawArc(track, center, radius, 1f, TrackColor, width);
        DrawArc(fill, center, radius, progress, phase == FormationState.Forming ? FormingColor : BreakingColor, width * 1.25f);
    }

    private void DrawArc(LineRenderer line, Vector3 center, float radius, float fraction, Color color, float width)
    {
        int count = Mathf.Clamp(Mathf.CeilToInt(Segments * fraction) + 1, 2, Segments + 1);
        float sweep = Mathf.Clamp01(fraction) * Mathf.PI * 2f;
        for (int index = 0; index < count; index++)
        {
            float angle = sweep * index / (count - 1);
            points[index] = center + new Vector3(Mathf.Sin(angle) * radius, 0f, Mathf.Cos(angle) * radius);
        }
        line.positionCount = count;
        line.SetPositions(points);
        line.startWidth = width;
        line.endWidth = width;
        line.startColor = color;
        line.endColor = color;
        line.loop = fraction >= 0.999f;
    }

    private void OnDestroy()
    {
        if (material != null) Destroy(material);
    }
}
