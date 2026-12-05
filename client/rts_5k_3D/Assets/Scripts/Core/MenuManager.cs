using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;

public class MenuManager : MonoBehaviour
{
    private static MenuManager _instance;
    public static MenuManager Instance
    {
        get
        {
            if (_instance == null)
            {
                var go = new GameObject(nameof(MenuManager));
                _instance = go.AddComponent<MenuManager>();
            }
            return _instance;
        }
    }

    public static MenuManager Existing => _instance;

    public static bool AnyMenuOpen => _instance != null && _instance.HasOpenMenu;

    private readonly List<MenuPanel> stack = new List<MenuPanel>();
    private readonly Dictionary<System.Type, MenuPanel> panelsByType =
        new Dictionary<System.Type, MenuPanel>();

    public MenuPanel Current => stack.Count > 0 ? stack[stack.Count - 1] : null;

    public bool HasOpenMenu => stack.Count > 0;

    public event System.Action StackChanged;

    private void Awake()
    {
        if (_instance != null && _instance != this)
        {
            Destroy(gameObject);
            return;
        }
        _instance = this;
    }

    private void Update()
    {
        if (WasBackPressed() && HasOpenMenu)
            Back();
    }

    private static bool WasBackPressed()
    {
        var kb = Keyboard.current;
        if (kb != null && kb.escapeKey.wasPressedThisFrame) return true;
        return false;
    }

    public T Get<T>() where T : MenuPanel
    {
        System.Type type = typeof(T);

        if (panelsByType.TryGetValue(type, out MenuPanel cached) && cached != null)
            return (T)cached;

        T[] found = FindObjectsByType<T>(
            FindObjectsInactive.Include, FindObjectsSortMode.None);

        if (found.Length == 0)
        {
            Debug.LogError($"[MenuManager] No {type.Name} found in the loaded scenes.");
            return null;
        }

        if (found.Length > 1)
            Debug.LogWarning($"[MenuManager] {found.Length} instances of {type.Name}; using the first.");

        panelsByType[type] = found[0];
        return found[0];
    }

    public void Open(MenuPanel menu)
    {
        if (menu == null) return;
        if (Current == menu) return;

        stack.Remove(menu);
        stack.Add(menu);

        RefreshVisibility();
        StackChanged?.Invoke();
    }

    public bool Back()
    {
        if (!HasOpenMenu) return false;

        var top = stack[stack.Count - 1];
        stack.RemoveAt(stack.Count - 1);
        top.SetVisible(false);

        RefreshVisibility();
        StackChanged?.Invoke();
        return true;
    }

    public void Close(MenuPanel menu)
    {
        if (menu == null) return;
        if (!stack.Remove(menu)) return;

        menu.SetVisible(false);
        RefreshVisibility();
        StackChanged?.Invoke();
    }

    public void CloseAll()
    {
        if (!HasOpenMenu) return;

        for (int i = 0; i < stack.Count; i++)
            stack[i].SetVisible(false);
        stack.Clear();

        StackChanged?.Invoke();
    }

    private void RefreshVisibility()
    {
        bool visible = true;
        for (int i = stack.Count - 1; i >= 0; i--)
        {
            stack[i].SetVisible(visible);
            if (!stack[i].IsOverlay) visible = false;
        }

        for (int i = 0; i < stack.Count; i++)
            if (stack[i].IsVisible) stack[i].transform.SetAsLastSibling();
    }
}
