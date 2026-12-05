using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.Controls;

public class MapCameraController : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private Camera cam;

    [Header("Zoom")]
    [SerializeField] private float minZoom = 5f;
    [SerializeField] private float maxZoom = 80f;
    [SerializeField] private float zoomSpeed = 5f;
    [SerializeField] private float zoomSmoothTime = 0.15f;

    [Header("Pan")]
    [SerializeField] private float panSmoothTime = 0.1f;

    [Header("Bounds")]
    [Tooltip("Clamp the camera RIG, not the camera frustum. Inset these from the actual ground edges to prevent the angled camera view from peeking past the map.")]
    [SerializeField] private float minX = -45f;
    [SerializeField] private float maxX = 45f;
    [SerializeField] private float minZ = -45f;
    [SerializeField] private float maxZ = 45f;

    [Header("Edge Scrolling (optional)")]
    [SerializeField] private bool enableEdgeScroll = false;
    [SerializeField] private float edgeScrollSpeed = 20f;
    [SerializeField] private float edgeScrollThreshold = 20f;

    private float targetZoom;
    private float zoomVelocity;

    private Vector3 targetPosition;
    private Vector3 panVelocity;
    private Vector2 lastPanScreenPosition;
    private bool isDragging;

    private float lastPinchDistance;
    private int pinchFirstTouchId = -1;
    private int pinchSecondTouchId = -1;
    private int panTouchId = -1;
    private readonly List<TouchControl> activeTouches = new List<TouchControl>(2);

    public static MapCameraController Instance { get; private set; }

    public float ReferenceFieldOfView { get; private set; } = 60f;

    private void Awake()
    {
        Instance = this;
        if (cam == null) cam = Camera.main;

        targetZoom = cam.fieldOfView;
        ReferenceFieldOfView = cam.fieldOfView;
        targetPosition = transform.position;
    }

    private void Update()
    {
        CollectActiveTouches();
        HandleZoom();
        HandlePan();
        HandleEdgeScroll();
        ClampPosition();
        SmoothMoveToTarget();
    }

    private void HandleZoom()
    {
        if (MenuBlocksMapInput)
        {
            lastPinchDistance = 0f;
        }
        else
        {
            float scroll = Mouse.current?.scroll.ReadValue().y ?? 0f;

            if (Mathf.Abs(scroll) > 0.01f)
            {
                targetZoom -= scroll * zoomSpeed;
                targetZoom = Mathf.Clamp(targetZoom, minZoom, maxZoom);
            }

            if (activeTouches.Count >= 2)
                HandlePinch(activeTouches[0], activeTouches[1]);
            else
                lastPinchDistance = 0f;
        }

        cam.fieldOfView = Mathf.SmoothDamp(
            cam.fieldOfView,
            targetZoom,
            ref zoomVelocity,
            zoomSmoothTime
        );
    }

    private void CollectActiveTouches()
    {
        activeTouches.Clear();
        Touchscreen touchscreen = Touchscreen.current;
        if (touchscreen == null) return;
        foreach (TouchControl touch in touchscreen.touches)
            if (touch.isInProgress) activeTouches.Add(touch);
    }

    private void HandlePinch(TouchControl firstTouch, TouchControl secondTouch)
    {
        int firstTouchId = firstTouch.touchId.ReadValue();
        int secondTouchId = secondTouch.touchId.ReadValue();
        if (firstTouchId != pinchFirstTouchId || secondTouchId != pinchSecondTouchId)
        {
            pinchFirstTouchId = firstTouchId;
            pinchSecondTouchId = secondTouchId;
            lastPinchDistance = 0f;
        }

        float currentDistance = Vector2.Distance(firstTouch.position.ReadValue(), secondTouch.position.ReadValue());
        if (lastPinchDistance > 0f && currentDistance > 0f)
            targetZoom = Mathf.Clamp(targetZoom * lastPinchDistance / currentDistance, minZoom, maxZoom);
        lastPinchDistance = currentDistance;
    }

    private static bool MenuBlocksMapInput => MenuManager.AnyMenuOpen;

    private void HandlePan()
    {
        if (MenuBlocksMapInput)
        {
            isDragging = false;
            panTouchId = -1;
            return;
        }

        if (MarchGestureHandler.IsPressingGestureSource || MarchGestureHandler.IsDraggingMarch)
        {
            panTouchId = -1;
            return;
        }

        if (activeTouches.Count == 1)
        {
            HandleTouchPan(activeTouches[0]);
            return;
        }

        panTouchId = -1;
        if (activeTouches.Count >= 2) return;

        if (Mouse.current == null) return;

        Vector2 mousePosition = Mouse.current.position.ReadValue();
        if (Mouse.current.rightButton.wasPressedThisFrame ||
            Mouse.current.middleButton.wasPressedThisFrame)
        {
            lastPanScreenPosition = mousePosition;
            isDragging = true;
        }

        if (isDragging && (Mouse.current.rightButton.isPressed || Mouse.current.middleButton.isPressed))
            PanToScreenPosition(mousePosition);

        if (Mouse.current.rightButton.wasReleasedThisFrame ||
            Mouse.current.middleButton.wasReleasedThisFrame)
            isDragging = false;

    }

    private void HandleTouchPan(TouchControl touch)
    {
        int touchId = touch.touchId.ReadValue();
        Vector2 touchPosition = touch.position.ReadValue();
        if (touchId != panTouchId)
        {
            panTouchId = touchId;
            lastPanScreenPosition = touchPosition;
            return;
        }

        PanToScreenPosition(touchPosition);
    }

    private void PanToScreenPosition(Vector2 screenPosition)
    {
        Vector3 difference = GetWorldPoint(lastPanScreenPosition) - GetWorldPoint(screenPosition);
        targetPosition += new Vector3(difference.x, 0f, difference.z);
        lastPanScreenPosition = screenPosition;
    }

    private void HandleEdgeScroll()
    {
        if (MenuBlocksMapInput) return;
        if (!enableEdgeScroll && !MarchGestureHandler.IsDraggingMarch) return;
        if (Mouse.current == null) return;

        var mousePos = Mouse.current.position.ReadValue();

        if (mousePos.x < 0f || mousePos.x > Screen.width ||
            mousePos.y < 0f || mousePos.y > Screen.height)
            return;

        var move = Vector3.zero;

        if (mousePos.x < edgeScrollThreshold) move.x -= 1f;
        if (mousePos.x > Screen.width - edgeScrollThreshold) move.x += 1f;
        if (mousePos.y < edgeScrollThreshold) move.z -= 1f;
        if (mousePos.y > Screen.height - edgeScrollThreshold) move.z += 1f;

        if (move != Vector3.zero)
        {
            var rotated = transform.rotation * move;
            targetPosition += new Vector3(rotated.x, 0f, rotated.z) * edgeScrollSpeed * Time.deltaTime;
        }
    }

    private void SmoothMoveToTarget()
    {
        transform.position = Vector3.SmoothDamp(
            transform.position,
            targetPosition,
            ref panVelocity,
            panSmoothTime
        );
    }

    private void ClampPosition()
    {
        targetPosition.x = Mathf.Clamp(targetPosition.x, minX, maxX);
        targetPosition.z = Mathf.Clamp(targetPosition.z, minZ, maxZ);
        targetPosition.y = 0f;
    }

    private Vector3 GetWorldPoint(Vector2 screenPos)
    {
        var ray = cam.ScreenPointToRay(screenPos);
        var plane = new Plane(Vector3.up, Vector3.zero);

        if (plane.Raycast(ray, out float distance))
            return ray.GetPoint(distance);

        return transform.position;
    }

    public Vector3 ScreenToWorldOnGround(Vector2 screenPos)
    {
        return GetWorldPoint(screenPos);
    }

    public void MoveCameraTo(Vector3 worldPosition)
    {
        targetPosition = ComputeCenteredRigPosition(worldPosition);
    }

    public void SnapCameraTo(Vector3 worldPosition)
    {
        targetPosition = ComputeCenteredRigPosition(worldPosition);
        transform.position = targetPosition;
        panVelocity = Vector3.zero;
    }

    public bool IsCenteredOn(Vector3 worldPosition, float tolerance)
    {
        Vector3 desired = ComputeCenteredRigPosition(worldPosition);
        Vector3 delta = transform.position - desired;
        delta.y = 0f;
        return delta.sqrMagnitude <= tolerance * tolerance;
    }

    private Vector3 ComputeCenteredRigPosition(Vector3 worldPosition)
    {
        Vector3 screenCenterGround = GetWorldPoint(
            new Vector2(Screen.width * 0.5f, Screen.height * 0.5f));

        Vector3 offset = screenCenterGround - transform.position;
        offset.y = 0f;

        Vector3 desired = new Vector3(worldPosition.x, 0f, worldPosition.z) - offset;
        desired.x = Mathf.Clamp(desired.x, minX, maxX);
        desired.z = Mathf.Clamp(desired.z, minZ, maxZ);
        desired.y = 0f;
        return desired;
    }
}
