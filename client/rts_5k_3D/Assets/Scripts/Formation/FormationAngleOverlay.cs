using UnityEngine;

[RequireComponent(typeof(MarchMarker))]
public class FormationAngleOverlay : MonoBehaviour
{
    private const int ArcSteps = 48;
    private const float RadiusInTroopRadii = 1.9f;
    private const float InnerFraction = 0.35f;
    private const float GroundLift = 0.06f;

    private static readonly Color FrontColor = new Color(0.25f, 0.85f, 0.35f, 0.42f);
    private static readonly Color RearColor = new Color(0.95f, 0.25f, 0.2f, 0.42f);
    private static readonly Color SideColor = new Color(0.85f, 0.85f, 0.85f, 0.12f);
    private static readonly Color ArrowColor = new Color(1f, 1f, 1f, 0.9f);

    private MarchMarker marker;
    private GameObject fanObject;
    private MeshRenderer fanRenderer;
    private Material fanMaterial;
    private LineRenderer arrow;
    private Material arrowMaterial;
    private string builtFor;

    private void Awake()
    {
        marker = GetComponent<MarchMarker>();
        fanObject = new GameObject("FormationAngles");
        fanObject.transform.SetParent(transform, false);
        fanObject.AddComponent<MeshFilter>();
        fanRenderer = fanObject.AddComponent<MeshRenderer>();
        fanRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        fanRenderer.receiveShadows = false;
        fanMaterial = new Material(Shader.Find("Sprites/Default"));
        fanRenderer.sharedMaterial = fanMaterial;

        GameObject arrowObject = new GameObject("FormationFacing");
        arrowObject.transform.SetParent(fanObject.transform, false);
        arrow = arrowObject.AddComponent<LineRenderer>();
        arrow.useWorldSpace = false;
        arrow.alignment = LineAlignment.TransformZ;
        arrow.positionCount = 5;
        arrow.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        arrowMaterial = new Material(Shader.Find("Sprites/Default"));
        arrow.sharedMaterial = arrowMaterial;
        arrow.startColor = ArrowColor;
        arrow.endColor = ArrowColor;
        arrowObject.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
        SetVisible(false);
    }

    private void SetVisible(bool visible)
    {
        if (fanObject.activeSelf != visible) fanObject.SetActive(visible);
    }

    private static float TileWorldSize()
    {
        WorldMapManager map = WorldMapManager.Instance;
        if (map == null) return 1f;
        float size = Vector3.Distance(map.CoordToWorldPos(0f, 0f), map.CoordToWorldPos(1f, 0f));
        return size > 0f ? size : 1f;
    }

    private void LateUpdate()
    {
        FormationState state = marker.FormationState;
        string phase = state.PhaseAt(ServerClock.UtcNow);
        if (!FormationDebug.ShowAngles || phase == FormationState.None || !FormationRules.TryGet(state.Key, out FormationRule rule))
        {
            SetVisible(false);
            return;
        }
        SetVisible(true);

        float radius = Mathf.Max(0.5f, marker.Data != null ? marker.Data.standoffRadius : 1f) * TileWorldSize() * RadiusInTroopRadii;
        string signature = $"{state.Key}:{radius:F2}";
        if (builtFor != signature)
        {
            BuildFan(rule, radius);
            builtFor = signature;
        }

        WorldMapManager map = WorldMapManager.Instance;
        float groundY = map != null ? map.GroundY : transform.position.y;
        fanObject.transform.position = new Vector3(transform.position.x, groundY + GroundLift, transform.position.z);
        fanObject.transform.rotation = FacingRotation(state.FacingRadians);

        float strength = phase == FormationState.Formed ? 1f : 0.45f;
        fanMaterial.color = new Color(1f, 1f, 1f, strength);
        arrowMaterial.color = new Color(1f, 1f, 1f, strength);
    }

    private static Quaternion FacingRotation(float facingRadians)
    {
        WorldMapManager map = WorldMapManager.Instance;
        if (map == null) return Quaternion.identity;
        Vector3 direction = map.CoordToWorldPos(Mathf.Cos(facingRadians), Mathf.Sin(facingRadians)) - map.CoordToWorldPos(0f, 0f);
        direction.y = 0f;
        return direction.sqrMagnitude > 0.0001f ? Quaternion.LookRotation(direction) : Quaternion.identity;
    }

    private void BuildFan(FormationRule rule, float radius)
    {
        Vector3[] vertices = new Vector3[(ArcSteps + 1) * 2];
        Color[] colors = new Color[vertices.Length];
        int[] triangles = new int[ArcSteps * 6];
        float inner = radius * InnerFraction;
        for (int step = 0; step <= ArcSteps; step++)
        {
            float angle = -180f + 360f * step / ArcSteps;
            float absolute = Mathf.Abs(angle);
            Color color = absolute <= rule.FrontArcDegrees ? FrontColor : absolute >= rule.RearArcDegrees ? RearColor : SideColor;
            float radians = angle * Mathf.Deg2Rad;
            Vector3 direction = new Vector3(Mathf.Sin(radians), 0f, Mathf.Cos(radians));
            vertices[step * 2] = direction * inner;
            vertices[step * 2 + 1] = direction * radius;
            Color innerColor = color;
            innerColor.a *= 0.35f;
            colors[step * 2] = innerColor;
            colors[step * 2 + 1] = color;
        }
        for (int step = 0; step < ArcSteps; step++)
        {
            int baseVertex = step * 2;
            int index = step * 6;
            triangles[index] = baseVertex;
            triangles[index + 1] = baseVertex + 1;
            triangles[index + 2] = baseVertex + 3;
            triangles[index + 3] = baseVertex;
            triangles[index + 4] = baseVertex + 3;
            triangles[index + 5] = baseVertex + 2;
        }
        Mesh mesh = new Mesh { name = "FormationAngles" };
        mesh.vertices = vertices;
        mesh.colors = colors;
        mesh.triangles = triangles;
        mesh.RecalculateBounds();
        MeshFilter filter = fanObject.GetComponent<MeshFilter>();
        if (filter.sharedMesh != null) Destroy(filter.sharedMesh);
        filter.sharedMesh = mesh;

        float width = radius * 0.06f;
        arrow.startWidth = width;
        arrow.endWidth = width;
        float tip = radius * 1.12f;
        float barb = radius * 0.16f;
        arrow.SetPositions(new[]
        {
            new Vector3(0f, inner, 0f),
            new Vector3(0f, tip, 0f),
            new Vector3(-barb, tip - barb, 0f),
            new Vector3(0f, tip, 0f),
            new Vector3(barb, tip - barb, 0f),
        });
    }

    private void OnDestroy()
    {
        MeshFilter filter = fanObject != null ? fanObject.GetComponent<MeshFilter>() : null;
        if (filter != null && filter.sharedMesh != null) Destroy(filter.sharedMesh);
        if (fanMaterial != null) Destroy(fanMaterial);
        if (arrowMaterial != null) Destroy(arrowMaterial);
    }
}
