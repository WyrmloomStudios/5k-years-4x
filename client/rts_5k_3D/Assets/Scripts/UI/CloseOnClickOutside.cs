using UnityEngine;
using UnityEngine.InputSystem;

public class CloseOnClickOutside : MonoBehaviour
{
    private RectTransform rect;
    private Canvas canvas;
    private int enabledFrame;

    private void Awake()
    {
        rect = transform as RectTransform;
        canvas = GetComponentInParent<Canvas>();
    }

    private void OnEnable() => enabledFrame = Time.frameCount;

    private void Update()
    {
        if (Time.frameCount == enabledFrame) return;
        if (EditModeManager.IsEditing) return;
        if (!PressedThisFrame(out Vector2 pointerPos)) return;

        Camera cam = (canvas == null || canvas.renderMode == RenderMode.ScreenSpaceOverlay)
            ? null
            : canvas.worldCamera;

        bool inside = RectTransformUtility.RectangleContainsScreenPoint(rect, pointerPos, cam);
        if (!inside)
            gameObject.SetActive(false);
    }

    private static bool PressedThisFrame(out Vector2 pointerPos)
    {
        if (Touchscreen.current != null &&
            Touchscreen.current.primaryTouch.press.wasPressedThisFrame)
        {
            pointerPos = Touchscreen.current.primaryTouch.position.ReadValue();
            return true;
        }

        if (Mouse.current != null && Mouse.current.leftButton.wasPressedThisFrame)
        {
            pointerPos = Mouse.current.position.ReadValue();
            return true;
        }

        pointerPos = default;
        return false;
    }
}
