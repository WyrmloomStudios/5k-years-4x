using UnityEngine;
using UnityEngine.Events;

public class MenuPanel : MonoBehaviour
{
    [Tooltip("Optional identifier, handy for debugging the menu stack.")]
    [SerializeField] private string menuId;

    [Tooltip("Overlay menus sit ON TOP of the menu below them without hiding it " +
             "(e.g. an item-detail popup over the inventory). Non-overlay menus " +
             "hide everything below them in the stack.")]
    [SerializeField] private bool isOverlay;

    [Tooltip("When hidden, also SetActive(false). Turn this OFF for animated panels " +
             "that deactivate themselves at the end of a slide/fade out.")]
    [SerializeField] private bool deactivateOnHide = true;

    [Header("Visibility hooks (optional)")]
    [SerializeField] private UnityEvent onShow;
    [SerializeField] private UnityEvent onHide;

    public string MenuId => string.IsNullOrEmpty(menuId) ? name : menuId;
    public bool IsOverlay => isOverlay;
    public bool IsVisible { get; private set; }

    public void Open() => MenuManager.Instance.Open(this);
    public void Close() => MenuManager.Instance.Close(this);
    public void Back() => MenuManager.Instance.Back();

    protected virtual void OnDestroy()
    {
        MenuManager.Existing?.Close(this);
    }

    public void SetVisible(bool visible)
    {
        if (visible == IsVisible && gameObject.activeSelf == visible) return;
        IsVisible = visible;

        if (visible)
        {
            gameObject.SetActive(true);
            onShow?.Invoke();
        }
        else
        {
            onHide?.Invoke();
            if (deactivateOnHide) gameObject.SetActive(false);
        }
    }
}
