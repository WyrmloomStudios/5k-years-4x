using UnityEngine;

[RequireComponent(typeof(Collider))]
[RequireComponent(typeof(MarchPathIndicator))]
public class MarchMoveGestureHandler : MonoBehaviour
{
    [Header("Settings")]
    [SerializeField] private float dragThreshold = 0.2f;
    [SerializeField] private float lineYOffset = 0.1f;

    private MarchMarker marker;
    private Selectable ownSelectable;
    private MarchMoveGesture gesture;

    private void Awake()
    {
        marker = GetComponent<MarchMarker>();
        ownSelectable = GetComponent<Selectable>();
        gesture = new MarchMoveGesture(OwnMarchId, () => transform.position, () => ownSelectable, dragThreshold, lineYOffset);
    }

    private string OwnMarchId()
    {
        if (marker == null) marker = GetComponent<MarchMarker>();
        return marker != null ? marker.MarchId : null;
    }

    private void OnMouseDown()
    {
        if (SelectionManager.IsPointerOverUI()) return;
        gesture.Begin();
    }

    private void Update() => gesture.Tick();

    private void OnDisable()
    {
        if (gesture != null && gesture.IsPressing) gesture.Cancel();
    }

    private void OnMouseDrag() => gesture.Continue();

    private void OnMouseUp() => gesture.End();
}
