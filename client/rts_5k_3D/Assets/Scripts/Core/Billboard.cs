using UnityEngine;

public class Billboard : MonoBehaviour
{
    public enum BillboardMode { Full, YOnly, ScreenAligned }

    [SerializeField] private BillboardMode mode = BillboardMode.Full;
    [Tooltip("Keep this object the same size on screen as the map camera zooms. Only the outermost billboard of a hierarchy scales, so nested ones are not doubled.")]
    [SerializeField] private bool keepScreenSize = true;

    private Camera cam;

    private void Awake()
    {
        if (!keepScreenSize) return;
        if (GetComponent<ConstantScreenSize>() != null) return;
        if (GetComponentInChildren<WorldSpaceUIScaler>(true) != null) return;
        if (transform.parent != null && transform.parent.GetComponentInParent<Billboard>(true) != null) return;
        gameObject.AddComponent<ConstantScreenSize>();
    }

    private void LateUpdate()
    {
        if (cam == null)
        {
            cam = Camera.main;
            if (cam == null) return;
        }

        if (mode == BillboardMode.ScreenAligned)
        {
            transform.rotation = cam.transform.rotation;
        }
        else if (mode == BillboardMode.Full)
        {
            Vector3 dir = transform.position - cam.transform.position;
            if (dir != Vector3.zero)
                transform.rotation = Quaternion.LookRotation(dir, cam.transform.up);
        }
        else
        {
            Vector3 dir = cam.transform.position - transform.position;
            dir.y = 0f;
            if (dir != Vector3.zero)
                transform.rotation = Quaternion.LookRotation(-dir);
        }
    }
}