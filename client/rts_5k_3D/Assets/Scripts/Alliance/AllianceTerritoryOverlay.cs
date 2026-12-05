using UnityEngine;

public class AllianceTerritoryOverlay : MonoBehaviour
{
    [SerializeField] private float borderWidth = 0.12f;
    [SerializeField] private float yOffset = 0.03f;
    [SerializeField] private float fadeFraction = 0.07f;
    [SerializeField] private float fadeAlpha = 0.45f;

    private MeshFilter meshFilter;
    private MeshRenderer meshRenderer;
    private LineRenderer border;
    private Material fillMaterial;
    private Material borderMaterial;
    private float currentRadius = -1f;

    private void Awake()
    {
        Shader shader = Shader.Find("Sprites/Default") ?? Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color");
        fillMaterial = new Material(shader);
        borderMaterial = new Material(shader);

        meshFilter = gameObject.AddComponent<MeshFilter>();
        meshRenderer = gameObject.AddComponent<MeshRenderer>();
        meshRenderer.sharedMaterial = fillMaterial;
        meshRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        meshRenderer.receiveShadows = false;

        GameObject borderObject = new GameObject("Border");
        borderObject.transform.SetParent(transform, false);
        border = borderObject.AddComponent<LineRenderer>();
        border.useWorldSpace = false;
        border.loop = true;
        border.alignment = LineAlignment.TransformZ;
        border.startWidth = borderWidth;
        border.endWidth = borderWidth;
        border.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        border.receiveShadows = false;
        border.sharedMaterial = borderMaterial;

        transform.localPosition = new Vector3(0f, yOffset, 0f);
        SetVisible(false);
    }

    private Color currentBorder;

    public void Configure(float worldHalfExtent, Color borderColor)
    {
        if (worldHalfExtent <= 0f)
        {
            SetVisible(false);
            return;
        }
        if (!Mathf.Approximately(worldHalfExtent, currentRadius) || currentBorder != borderColor)
        {
            currentRadius = worldHalfExtent;
            currentBorder = borderColor;
            BuildFadeBand(worldHalfExtent, borderColor);
            WriteBorder(worldHalfExtent);
        }
        fillMaterial.color = Color.white;
        borderMaterial.color = borderColor;
        border.startColor = borderColor;
        border.endColor = borderColor;
        SetVisible(true);
    }

    private void SetVisible(bool visible)
    {
        if (meshRenderer != null) meshRenderer.enabled = visible;
        if (border != null) border.enabled = visible;
    }

    private static Vector3[] Corners(float halfExtent) => new[]
    {
        new Vector3(-halfExtent, 0f, -halfExtent),
        new Vector3(-halfExtent, 0f, halfExtent),
        new Vector3(halfExtent, 0f, halfExtent),
        new Vector3(halfExtent, 0f, -halfExtent),
    };

    private void BuildFadeBand(float halfExtent, Color borderColor)
    {
        Mesh mesh = new Mesh { name = "TerritoryFadeBand" };
        float inner = halfExtent * (1f - fadeFraction);
        Vector3[] outerCorners = Corners(halfExtent);
        Vector3[] innerCorners = Corners(inner);
        Vector3[] vertices = new Vector3[8];
        Color[] colors = new Color[8];
        Color outerColor = new Color(borderColor.r, borderColor.g, borderColor.b, fadeAlpha);
        Color innerColor = new Color(borderColor.r, borderColor.g, borderColor.b, 0f);
        for (int index = 0; index < 4; index++)
        {
            vertices[index] = outerCorners[index];
            vertices[index + 4] = innerCorners[index];
            colors[index] = outerColor;
            colors[index + 4] = innerColor;
        }
        int[] triangles = new int[24];
        for (int index = 0; index < 4; index++)
        {
            int next = (index + 1) % 4;
            int baseIndex = index * 6;
            triangles[baseIndex] = index;
            triangles[baseIndex + 1] = next;
            triangles[baseIndex + 2] = index + 4;
            triangles[baseIndex + 3] = next;
            triangles[baseIndex + 4] = next + 4;
            triangles[baseIndex + 5] = index + 4;
        }
        mesh.vertices = vertices;
        mesh.colors = colors;
        mesh.triangles = triangles;
        mesh.RecalculateNormals();
        mesh.RecalculateBounds();
        if (meshFilter.sharedMesh != null) Destroy(meshFilter.sharedMesh);
        meshFilter.sharedMesh = mesh;
    }

    private void WriteBorder(float halfExtent)
    {
        Vector3[] corners = Corners(halfExtent);
        border.positionCount = corners.Length;
        border.SetPositions(corners);
    }

    private void OnDestroy()
    {
        if (fillMaterial != null) Destroy(fillMaterial);
        if (borderMaterial != null) Destroy(borderMaterial);
        if (meshFilter != null && meshFilter.sharedMesh != null) Destroy(meshFilter.sharedMesh);
    }
}
