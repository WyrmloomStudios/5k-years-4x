using UnityEngine;
using System.Collections.Generic;

[RequireComponent(typeof(LineRenderer))]
public class MarchPathRenderer : MonoBehaviour
{
    [Header("Line Settings")]
    [SerializeField] private float lineWidth = 0.1f;
    [SerializeField] private Color lineColor = new Color(1f, 0.8f, 0.2f, 0.8f);
    [SerializeField] private Material dottedLineMaterial;

    [Header("Arrow")]
    [SerializeField] private GameObject arrowHeadPrefab;
    private GameObject arrowInstance;

    private LineRenderer lineRenderer;

    private void Awake()
    {
        lineRenderer = GetComponent<LineRenderer>();
        lineRenderer.startWidth = lineWidth;
        lineRenderer.endWidth = lineWidth * 0.5f;
        lineRenderer.startColor = lineColor;
        lineRenderer.endColor = new Color(lineColor.r, lineColor.g, lineColor.b, 0.3f);
        lineRenderer.positionCount = 0;
        lineRenderer.sortingOrder = 5;

        if (dottedLineMaterial != null)
            lineRenderer.material = dottedLineMaterial;
        else if (lineRenderer.sharedMaterial == null || !lineRenderer.sharedMaterial.shader.isSupported)
        {
            Shader shader = Shader.Find("Sprites/Default") ?? Shader.Find("Universal Render Pipeline/Unlit");
            if (shader != null) lineRenderer.material = new Material(shader) { color = Color.white };
        }
    }

    public void DrawPath(List<Vector3> points)
    {
        if (points == null || points.Count < 2) return;

        lineRenderer.positionCount = points.Count;
        for (int i = 0; i < points.Count; i++)
            lineRenderer.SetPosition(i, points[i]);

        UpdateArrow(points[points.Count - 2], points[points.Count - 1]);
    }

    public void ClearPath()
    {
        lineRenderer.positionCount = 0;

        if (arrowInstance != null)
        {
            Destroy(arrowInstance);
            arrowInstance = null;
        }
    }

    private void UpdateArrow(Vector3 from, Vector3 to)
    {
        if (arrowHeadPrefab == null) return;

        if (arrowInstance == null)
            arrowInstance = Instantiate(arrowHeadPrefab, transform);

        arrowInstance.transform.position = to;

        var direction = to - from;
        direction.y = 0f;
        if (direction.sqrMagnitude > 0f)
            arrowInstance.transform.rotation = Quaternion.LookRotation(direction.normalized);
    }
}
