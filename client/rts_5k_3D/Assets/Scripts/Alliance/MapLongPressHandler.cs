using UnityEngine;
using UnityEngine.InputSystem;

public class MapLongPressHandler : MonoBehaviour
{
    [Tooltip("How long the pointer must stay down on empty ground before the build popup opens.")]
    [SerializeField] private float holdSeconds = 0.6f;
    [Tooltip("Pointer movement beyond this many pixels cancels the hold.")]
    [SerializeField] private float moveTolerance = 12f;

    private bool holding;
    private bool fired;
    private float pressTime;
    private Vector2 pressPosition;

    private void Update()
    {
        Pointer pointer = Pointer.current;
        if (pointer == null) return;
        AllianceBuildingManager manager = AllianceBuildingManager.Instance;
        if (manager == null) return;

        if (pointer.press.wasPressedThisFrame)
        {
            Vector2 position = pointer.position.ReadValue();
            bool overUi = SelectionManager.IsPointerOverUI(position);
            if (!overUi) BuildMenu.Current?.Close();

            string refusal = HoldRefusal(position, overUi);
            holding = refusal == null;
            if (!holding) Debug.Log($"[MapLongPress] hold not started: {refusal}");
            fired = false;
            pressTime = Time.unscaledTime;
            pressPosition = position;
            return;
        }

        if (!holding) return;

        if (!pointer.press.isPressed)
        {
            holding = false;
            return;
        }

        Vector2 current = pointer.position.ReadValue();
        if (Vector2.Distance(current, pressPosition) > moveTolerance)
        {
            holding = false;
            return;
        }

        if (fired || Time.unscaledTime - pressTime < holdSeconds) return;
        fired = true;
        holding = false;
        OpenPopup(current, manager);
    }

    private static string HoldRefusal(Vector2 position, bool overUi)
    {
        if (overUi) return "pointer over UI";
        if (MenuManager.AnyMenuOpen) return "a menu is open";
        if (FlagPlacer.IsPlacing) return "flag placement active";
        if (MarchGestureHandler.IsDraggingMarch) return "march drag in progress";
        if (MarchGestureHandler.IsPressingGestureSource) return "kingdom or march press in progress";
        if (Mouse.current != null && (Mouse.current.rightButton.isPressed || Mouse.current.middleButton.isPressed)) return "camera pan button held";
        if (SelectionManager.Instance == null) return "no SelectionManager";
        Selectable under = SelectionManager.Instance.RaycastSelectable(position);
        if (under != null) return $"selectable under pointer ({under.name})";
        return null;
    }

    private static void OpenPopup(Vector2 screenPosition, AllianceBuildingManager manager)
    {
        if (WorldMapManager.Instance == null) return;
        if (!WorldMapManager.Instance.TryRaycastGround(screenPosition, out Vector3 ground)) return;
        Vector2Int coord = WorldMapManager.Instance.WorldPosToCoord(ground);
        Debug.Log($"[MapLongPress] Hold on empty ground at ({coord.x}, {coord.y})");
        manager.ShowBuildMenu(coord);
    }
}
