using UnityEngine;
using UnityEngine.Serialization;

[RequireComponent(typeof(Collider))]
public abstract class Selectable : MonoBehaviour
{
    [Header("UI")]
    [Tooltip("Optional. World-space panel that follows this selectable while selected. Leave null if this selectable doesn't show a panel.")]
    [FormerlySerializedAs("marchPanelPrefab")]
    [FormerlySerializedAs("enemyArmyPanelPrefab")]
    [SerializeField] private GameObject panelPrefab;
    [Tooltip("Offset in screen pixels from the world position. Only used with FollowTarget placement.")]
    [SerializeField] private Vector2 screenOffset = new Vector2(0f, 60f);
    [Tooltip("ScreenBottom pins the panel to the bottom centre of the screen; FollowTarget keeps it over the selected object.")]
    [SerializeField] private PanelPlacement panelPlacement = PanelPlacement.FollowTarget;
    [Tooltip("Distance in canvas pixels from the bottom centre of the screen when pinned.")]
    [SerializeField] private Vector2 screenMargin = new Vector2(0f, 140f);

    public enum PanelPlacement { ScreenBottom, FollowTarget }

    public bool IsSelected { get; private set; }

    public void SetPanelPrefab(GameObject prefab) => panelPrefab = prefab;

    protected void SetPanelPlacement(PanelPlacement placement) => panelPlacement = placement;

    private GameObject panelInstance;
    private RectTransform panelRect;
    private RectTransform canvasRect;
    private Canvas uiCanvas;
    private Camera cam;

    internal void SetSelected(bool selected)
    {
        if (IsSelected == selected) return;
        IsSelected = selected;
        if (selected)
        {
            MapCameraController.Instance.MoveCameraTo(transform.position);
            ShowPanel();
            OnSelected();
        }
        else
        {
            OnDeselected();
            HidePanel();
        }
    }

    protected virtual void OnSelected() { }
    protected virtual void OnDeselected() { }

    protected virtual void InjectPanelDetails(GameObject panelInstance) { }

    public void DestroyPanel() => HidePanel();

    private void LateUpdate()
    {
        if (IsSelected && panelInstance != null && panelPlacement == PanelPlacement.FollowTarget)
            UpdatePanelPosition();
    }

    private void OnDisable()
    {
        if (IsSelected)
            SelectionManager.Instance?.DeselectIf(this);
    }

    private void ShowPanel()
    {
        Debug.Log($"[{GetType().Name}] ShowPanel");
        if (panelPrefab == null) return;
        if (!EnsureUiRefs())
        {
            Debug.LogWarning($"[{GetType().Name}] panelPrefab set but no MainCanvas / Camera available");
            return;
        }

        canvasRect    = uiCanvas.GetComponent<RectTransform>();
        panelInstance = Instantiate(panelPrefab, uiCanvas.transform, false);
        panelRect     = panelInstance.GetComponent<RectTransform>();

        InjectPanelDetails(panelInstance);
        if (panelPlacement == PanelPlacement.FollowTarget) UpdatePanelPosition();
        else PinToScreenBottom();

    }

    private void HidePanel()
    {
        if (panelInstance == null) return;
        Destroy(panelInstance);
        panelInstance = null;
        panelRect = null;
    }

    private void PinToScreenBottom()
    {
        if (panelRect == null) return;
        panelRect.anchorMin = new Vector2(0.5f, 0f);
        panelRect.anchorMax = new Vector2(0.5f, 0f);
        panelRect.pivot = new Vector2(0.5f, 0f);
        panelRect.anchoredPosition = screenMargin;
        panelInstance.SetActive(true);
    }

    private void UpdatePanelPosition()
    {
        if (!EnsureUiRefs() || panelRect == null || canvasRect == null) return;

        var screenPoint = cam.WorldToScreenPoint(transform.position);

        bool visible = screenPoint.z > 0f;
        if (panelInstance.activeSelf != visible)
            panelInstance.SetActive(visible);
        if (!visible) return;

        Camera canvasCamera = uiCanvas != null && uiCanvas.renderMode != RenderMode.ScreenSpaceOverlay
            ? uiCanvas.worldCamera
            : null;
        RectTransformUtility.ScreenPointToLocalPointInRectangle(
            canvasRect,
            (Vector2)screenPoint + screenOffset,
            canvasCamera,
            out Vector2 localPos
        );

        panelRect.anchoredPosition = localPos;
    }

    private bool EnsureUiRefs()
    {
        if (cam == null) cam = Camera.main;
        if (uiCanvas == null)
        {
            var canvasGO = GameObject.FindWithTag("CoreCanvas");
            if (canvasGO != null) uiCanvas = canvasGO.GetComponent<Canvas>();
        }
        return cam != null && uiCanvas != null;
    }
}
