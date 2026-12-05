using UnityEngine;

public class WorldRing : MonoBehaviour
{
    private LineRenderer line;
    private Material material;
    private int segments = 64;

    public static WorldRing Attach(Transform parent, string name, float yOffset = 0.025f)
    {
        GameObject holder = new GameObject(name);
        holder.transform.SetParent(parent, false);
        holder.transform.localPosition = new Vector3(0f, yOffset, 0f);
        holder.transform.localRotation = Quaternion.identity;
        WorldRing ring = holder.AddComponent<WorldRing>();
        ring.Build();
        return ring;
    }

    private void Build()
    {
        line = gameObject.AddComponent<LineRenderer>();
        line.useWorldSpace = false;
        line.loop = true;
        line.positionCount = segments;
        line.alignment = LineAlignment.TransformZ;
        line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        line.receiveShadows = false;
        Shader shader = Shader.Find("Sprites/Default") ?? Shader.Find("Universal Render Pipeline/Unlit");
        material = new Material(shader);
        line.material = material;
        line.enabled = false;
    }

    public void Configure(float worldRadius, Color color, float width)
    {
        if (line == null) return;
        Vector3 scale = transform.lossyScale;
        float scaleXZ = Mathf.Max(Mathf.Abs(scale.x), Mathf.Abs(scale.z));
        float localRadius = scaleXZ > 0.0001f ? worldRadius / scaleXZ : worldRadius;
        Vector3[] points = new Vector3[segments];
        for (int index = 0; index < segments; index++)
        {
            float angle = index / (float)segments * Mathf.PI * 2f;
            points[index] = new Vector3(Mathf.Cos(angle) * localRadius, 0f, Mathf.Sin(angle) * localRadius);
        }
        line.SetPositions(points);
        line.startWidth = width;
        line.endWidth = width;
        line.startColor = color;
        line.endColor = color;
        material.color = color;
    }

    public void SetParentTarget(Transform parent)
    {
        transform.SetParent(parent, false);
        transform.localPosition = new Vector3(0f, transform.localPosition.y, 0f);
        transform.localRotation = Quaternion.identity;
    }

    public void SetVisible(bool visible)
    {
        if (line != null) line.enabled = visible;
    }

    private void OnDestroy()
    {
        if (material != null) Destroy(material);
    }
}
