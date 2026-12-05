using System;
using UnityEngine;

public class EditModeManager : MonoBehaviour
{
    public static EditModeManager Instance { get; private set; }

    public static bool IsEditing { get; private set; }
    public static event Action<bool> EditModeChanged;

    private void Awake()
    {
        Instance = this;
        IsEditing = false;
    }

    private void OnEnable()
    {
        SceneSwapper.OnContentSceneChanged += OnContentSceneChanged;
    }

    private void OnDisable()
    {
        SceneSwapper.OnContentSceneChanged -= OnContentSceneChanged;
    }

    private void OnContentSceneChanged(string sceneName)
    {
        if (sceneName != SceneSwapper.KingdomScene)
            ExitEditMode();
    }

    public void Toggle() => SetEditMode(!IsEditing);
    public void EnterEditMode() => SetEditMode(true);
    public void ExitEditMode() => SetEditMode(false);

    public void SetEditMode(bool on)
    {
        if (IsEditing == on) return;

        IsEditing = on;

        if (!on && BuildingPlacer.Instance != null)
            BuildingPlacer.Instance.CancelPlacement();

        EditModeChanged?.Invoke(on);
    }
}
