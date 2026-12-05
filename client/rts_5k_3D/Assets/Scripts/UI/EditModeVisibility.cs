using UnityEngine;

[RequireComponent(typeof(CanvasGroup))]
public class EditModeVisibility : MonoBehaviour
{
    [Tooltip("ON  = visible only during edit mode (e.g. edit / placement controls).\n" +
             "OFF = hidden during edit mode (e.g. the normal HUD).")]
    [SerializeField] private bool visibleInEditMode;

    private CanvasGroup group;

    private void Awake() => group = GetComponent<CanvasGroup>();

    private void OnEnable()
    {
        EditModeManager.EditModeChanged += Apply;
        Apply(EditModeManager.IsEditing);
    }

    private void OnDisable()
    {
        EditModeManager.EditModeChanged -= Apply;
    }

    private void Apply(bool editing)
    {
        bool visible = editing == visibleInEditMode;
        group.alpha = visible ? 1f : 0f;
        group.interactable = visible;
        group.blocksRaycasts = visible;
        Debug.Log($"[EditModeVisibility] {name}: editing={editing} " +
                  $"visibleInEditMode={visibleInEditMode} -> visible={visible} alpha={group.alpha} " +
                  $"activeInHierarchy={gameObject.activeInHierarchy}");
    }
}
