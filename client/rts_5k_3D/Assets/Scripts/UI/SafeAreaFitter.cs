using UnityEngine;

[RequireComponent(typeof(RectTransform))]
[DisallowMultipleComponent]
public class SafeAreaFitter : MonoBehaviour
{
    [Header("Edges")]
    [Tooltip("Uncheck an edge to let content run to the screen edge there. Useful for a background or a bar that should bleed under the notch.")]
    [SerializeField] private bool insetLeft = true;
    [SerializeField] private bool insetRight = true;
    [SerializeField] private bool insetTop = true;
    [SerializeField] private bool insetBottom = true;

    private RectTransform panel;
    private Rect appliedSafeArea;
    private Vector2Int appliedScreenSize;
    private ScreenOrientation appliedOrientation;
    private bool hasApplied;

    private void Awake()
    {
        panel = GetComponent<RectTransform>();
        ApplySafeArea();
    }

    private void OnEnable()
    {
        ApplySafeArea();
    }

    private void Update()
    {
        if (hasApplied
            && Screen.safeArea == appliedSafeArea
            && Screen.width == appliedScreenSize.x
            && Screen.height == appliedScreenSize.y
            && Screen.orientation == appliedOrientation)
        {
            return;
        }

        ApplySafeArea();
    }

    private void ApplySafeArea()
    {
        if (panel == null) panel = GetComponent<RectTransform>();

        int screenWidth = Screen.width;
        int screenHeight = Screen.height;
        if (screenWidth <= 0 || screenHeight <= 0) return;

        Rect safeArea = Screen.safeArea;

        Vector2 anchorMin = new Vector2(
            safeArea.xMin / screenWidth,
            safeArea.yMin / screenHeight);
        Vector2 anchorMax = new Vector2(
            safeArea.xMax / screenWidth,
            safeArea.yMax / screenHeight);

        if (!insetLeft) anchorMin.x = 0f;
        if (!insetBottom) anchorMin.y = 0f;
        if (!insetRight) anchorMax.x = 1f;
        if (!insetTop) anchorMax.y = 1f;

        if (anchorMax.x <= anchorMin.x || anchorMax.y <= anchorMin.y) return;

        panel.anchorMin = anchorMin;
        panel.anchorMax = anchorMax;
        panel.offsetMin = Vector2.zero;
        panel.offsetMax = Vector2.zero;

        appliedSafeArea = safeArea;
        appliedScreenSize = new Vector2Int(screenWidth, screenHeight);
        appliedOrientation = Screen.orientation;
        hasApplied = true;
    }
}
