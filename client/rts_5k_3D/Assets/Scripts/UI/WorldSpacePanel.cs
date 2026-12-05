using UnityEngine;
using UnityEngine.UI;

[RequireComponent(typeof(Canvas))]
public class WorldSpacePanel : MonoBehaviour
{
    [SerializeField] private float worldScale = 0.01f;
    [SerializeField] private Vector3 offset = new Vector3(0f, 3.5f, 0f);

    private Canvas canvas;

    private void Awake()
    {
        canvas = GetComponent<Canvas>();
        canvas.renderMode = RenderMode.WorldSpace;
        canvas.worldCamera = Camera.main;
        if (GetComponent<GraphicRaycaster>() == null) gameObject.AddComponent<GraphicRaycaster>();
        if (GetComponent<Billboard>() == null) gameObject.AddComponent<Billboard>();
        RectTransform rect = GetComponent<RectTransform>();
        rect.pivot = new Vector2(0.5f, 0f);
        ApplyWorldScale();
    }

    private void ApplyWorldScale()
    {
        transform.localScale = Vector3.one * worldScale;
        GetComponent<ConstantScreenSize>()?.SetBaseScale(Vector3.one * worldScale);
    }

    private void Start()
    {
        LayoutRebuilder.ForceRebuildLayoutImmediate(GetComponent<RectTransform>());
    }

    public void PlaceAt(Vector3 worldPosition)
    {
        transform.SetParent(null, true);
        transform.position = worldPosition + offset;
        ApplyWorldScale();
    }

    public void AttachTo(Transform parent)
    {
        transform.SetParent(parent, false);
        transform.localPosition = offset;
        transform.localRotation = Quaternion.identity;
        ApplyWorldScale();
    }
}
