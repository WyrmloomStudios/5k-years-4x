using UnityEngine;

public class DecorationExclusionZone : MonoBehaviour
{
    public enum ZoneShape { Circle, Box }

    [SerializeField] private ZoneShape shape = ZoneShape.Circle;

    [Header("Circle")]
    [Tooltip("Keep-out radius in world units, measured on the XZ plane from this object's position.")]
    [SerializeField] private float radius = 3f;

    [Tooltip("If set, ignore the manual radius and fit it to the combined XZ bounds of this object's renderers at startup.")]
    [SerializeField] private bool fitToRenderers = false;

    [Tooltip("Extra padding added to the auto-fitted radius so decorations don't hug the object's edge.")]
    [SerializeField] private float fitPadding = 0.5f;

    [Header("Box")]
    [Tooltip("Full size on the local X and Z axes, in world units. The box is rotated by this object's Y rotation.")]
    [SerializeField] private Vector2 boxSize = new Vector2(3f, 3f);

    private void Start()
    {
        if (MapDecorationSpawner.Instance == null) return;

        var center = new Vector2(transform.position.x, transform.position.z);

        if (shape == ZoneShape.Box)
        {
            MapDecorationSpawner.Instance.RegisterExclusionBox(
                center, boxSize * 0.5f, transform.eulerAngles.y);
        }
        else
        {
            float r = fitToRenderers ? ComputeRadiusFromRenderers() : radius;
            MapDecorationSpawner.Instance.RegisterExclusion(center, r);
        }
    }

    private float ComputeRadiusFromRenderers()
    {
        var renderers = GetComponentsInChildren<Renderer>();
        if (renderers.Length == 0) return radius;

        var bounds = renderers[0].bounds;
        for (int i = 1; i < renderers.Length; i++)
            bounds.Encapsulate(renderers[i].bounds);

        return Mathf.Max(bounds.extents.x, bounds.extents.z) + fitPadding;
    }

    private void OnDrawGizmosSelected()
    {
        Gizmos.color = new Color(1f, 0.4f, 0.2f, 0.6f);

        if (shape == ZoneShape.Box)
        {
            var prev = Gizmos.matrix;
            Gizmos.matrix = Matrix4x4.TRS(
                transform.position,
                Quaternion.Euler(0f, transform.eulerAngles.y, 0f),
                Vector3.one);
            Gizmos.DrawWireCube(Vector3.zero, new Vector3(boxSize.x, 0.1f, boxSize.y));
            Gizmos.matrix = prev;
            return;
        }

        float r = fitToRenderers ? ComputeRadiusFromRenderers() : radius;
        DrawWireCircleXZ(transform.position, r);
    }

    private static void DrawWireCircleXZ(Vector3 c, float r)
    {
        const int segments = 32;
        Vector3 prev = c + new Vector3(r, 0f, 0f);
        for (int i = 1; i <= segments; i++)
        {
            float a = i / (float)segments * Mathf.PI * 2f;
            Vector3 next = c + new Vector3(Mathf.Cos(a) * r, 0f, Mathf.Sin(a) * r);
            Gizmos.DrawLine(prev, next);
            prev = next;
        }
    }
}
