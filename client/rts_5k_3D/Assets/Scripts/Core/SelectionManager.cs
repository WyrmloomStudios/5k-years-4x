using System;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem;

public class SelectionManager : MonoBehaviour
{
    public static SelectionManager Instance { get; private set; }

    [SerializeField] private LayerMask selectableMask = ~0;
    [SerializeField] private float dragCancelThreshold = 10f;

    public Selectable Current { get; private set; }
    public event Action<Selectable> OnSelectionChanged;

    public Selectable HoverPreview { get; private set; }
    public event Action<Selectable> OnHoverPreviewChanged;

    private Camera cam;
    private Selectable pressedTarget;
    private Vector2 pressScreenPos;
    private bool pressedOverUI;

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;
        cam = Camera.main;
    }

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    private void Update()
    {
        var pointer = Pointer.current;
        if (pointer == null) return;
        if (cam == null) cam = Camera.main;
        if (cam == null) return;

        if (MarchGestureHandler.IsDraggingMarch) return;
        if (FlagPlacer.IsPlacing) return;
        if (BuildingPlacer.IsPlacingNow) return;

        if (pointer.press.wasPressedThisFrame)
            HandlePress(pointer);

        if (pointer.press.wasReleasedThisFrame)
            HandleRelease(pointer);
    }

    private void HandlePress(Pointer pointer)
    {
        pressScreenPos = pointer.position.ReadValue();
        pressedOverUI = IsPointerOverUI();
        pressedTarget = pressedOverUI ? null : Raycast(pressScreenPos);
    }
    private void HandleRelease(Pointer pointer)
    {
        if (pressedOverUI) { pressedTarget = null; return; }

        var screenPos = pointer.position.ReadValue();

        if (Vector2.Distance(screenPos, pressScreenPos) > dragCancelThreshold)
        {
            pressedTarget = null;
            return;
        }

        var releaseTarget = Raycast(screenPos);

        if (releaseTarget != pressedTarget)
        {
            pressedTarget = null;
            return;
        }

        Select(releaseTarget);
        pressedTarget = null;
    }

    public void Select(Selectable target)
    {
        if (Current == target) return;

        if (Current != null) Current.SetSelected(false);
        Current = target;
        if (Current != null) Current.SetSelected(true);

        OnSelectionChanged?.Invoke(Current);
    }

    public void Deselect() => Select(null);

    public void SetHoverPreview(Selectable target)
    {
        if (HoverPreview == target) return;
        HoverPreview = target;
        OnHoverPreviewChanged?.Invoke(HoverPreview);
    }

    public void ClearHoverPreview() => SetHoverPreview(null);

    public Selectable RaycastSelectable(Vector2 screenPos)
    {
        if (cam == null) cam = Camera.main;
        if (cam == null) return null;
        return Raycast(screenPos);
    }

    internal void DeselectIf(Selectable target)
    {
        if (Current == target) Select(null);
    }

    private Selectable Raycast(Vector2 screenPos)
    {
        var ray = cam.ScreenPointToRay(screenPos);
        if (Physics.Raycast(ray, out RaycastHit hit, 1000f, selectableMask, QueryTriggerInteraction.Collide))
            return hit.collider.GetComponentInParent<Selectable>();
        return null;
    }

    public static bool IsPointerOverUI()
    {
        return Pointer.current != null && IsPointerOverUI(Pointer.current.position.ReadValue());
    }

    public static bool IsPointerOverUI(Vector2 screenPos)
    {
        EventSystem eventSystem = EventSystem.current;
        if (eventSystem == null) return false;
        PointerEventData eventData = new PointerEventData(eventSystem) { position = screenPos };
        uiHits.Clear();
        eventSystem.RaycastAll(eventData, uiHits);
        foreach (RaycastResult hit in uiHits)
        {
            if (hit.module is UnityEngine.UIElements.WorldDocumentRaycaster && hit.document == null) continue;
            return true;
        }
        return false;
    }

    private static readonly System.Collections.Generic.List<RaycastResult> uiHits = new System.Collections.Generic.List<RaycastResult>();
}
