using UnityEngine;

public class ConstantScreenSize : MonoBehaviour
{
    [Tooltip("1 keeps the authored on-screen size at every zoom; 0 leaves the object at its world size.")]
    [Range(0f, 1f)]
    [SerializeField] private float strength = 1f;
    [Tooltip("Smallest multiple of the authored scale, reached when zoomed far in.")]
    [SerializeField] private float minScale = 0.35f;
    [Tooltip("Largest multiple of the authored scale, reached when zoomed far out.")]
    [SerializeField] private float maxScale = 3f;

    private static Camera referenceCamera;
    private static float referenceSpan;

    private Vector3 baseScale;
    private bool hasBase;
    private ConstantScreenSize ancestor;
    private bool ancestorKnown;

    public Vector3 BaseScale => hasBase ? baseScale : transform.localScale;

    public void SetBaseScale(Vector3 scale)
    {
        baseScale = scale;
        hasBase = true;
    }

    private void Start()
    {
        if (!hasBase) SetBaseScale(transform.localScale);
    }

    private static float SpanAt(Camera camera, Vector3 worldPosition)
    {
        if (camera.orthographic) return camera.orthographicSize;
        float depth = Vector3.Dot(worldPosition - camera.transform.position, camera.transform.forward);
        return Mathf.Max(0.01f, depth) * Mathf.Tan(camera.fieldOfView * 0.5f * Mathf.Deg2Rad);
    }

    private static bool TryReference(Camera camera, out float span)
    {
        span = 0f;
        if (camera == null || MapCameraController.Instance == null) return false;
        if (referenceCamera != camera)
        {
            referenceCamera = camera;
            float groundY = WorldMapManager.Instance != null ? WorldMapManager.Instance.GroundY : 0f;
            Ray centre = camera.ViewportPointToRay(new Vector3(0.5f, 0.5f, 0f));
            Plane ground = new Plane(Vector3.up, new Vector3(0f, groundY, 0f));
            Vector3 focus = ground.Raycast(centre, out float enter) ? centre.GetPoint(enter) : camera.transform.position + camera.transform.forward * 20f;
            float depth = Vector3.Dot(focus - camera.transform.position, camera.transform.forward);
            float fov = camera.orthographic ? 0f : MapCameraController.Instance.ReferenceFieldOfView;
            referenceSpan = camera.orthographic
                ? camera.orthographicSize
                : Mathf.Max(0.01f, depth) * Mathf.Tan(fov * 0.5f * Mathf.Deg2Rad);
        }
        span = referenceSpan;
        return span > 0f;
    }

    private void OnTransformParentChanged()
    {
        ancestorKnown = false;
    }

    private bool NestedUnderAnotherScaler()
    {
        if (!ancestorKnown)
        {
            ConstantScreenSize previous = ancestor;
            ancestor = transform.parent != null ? transform.parent.GetComponentInParent<ConstantScreenSize>() : null;
            ancestorKnown = true;
            if (ancestor != null && previous == null && hasBase) transform.localScale = baseScale;
        }
        return ancestor != null;
    }

    private void LateUpdate()
    {
        if (!hasBase) return;
        if (NestedUnderAnotherScaler()) return;
        Camera camera = Camera.main;
        if (!TryReference(camera, out float reference))
        {
            transform.localScale = baseScale;
            return;
        }
        float ratio = Mathf.Clamp(SpanAt(camera, transform.position) / reference, minScale, maxScale);
        transform.localScale = baseScale * Mathf.Pow(ratio, strength);
    }
}
