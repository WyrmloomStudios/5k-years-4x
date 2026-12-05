using UnityEngine;
using System.Collections.Generic;

public enum BuildingSelectableActions
{
    Upgrade,
    Train,
    Research,
    Move,
    Destroy,
}

[RequireComponent(typeof(KingdomBuilding))]
public class BuildingSelectable : Selectable
{
    private KingdomBuilding building;
    public List<BuildingSelectableActions> actions;
    [SerializeField] private GameObject actionButtonPrefab;
    [SerializeField] private GameObject buildingCanvas;
    [SerializeField] private BuildingInfoPanel infoPanel;

    private void Awake()
    {
        building = GetComponent<KingdomBuilding>();
        SetPanelPrefab(null);
        if (infoPanel != null && !IsSelected) infoPanel.Hide();
    }

    protected override void OnSelected()
    {
        EditModeManager.EditModeChanged += OnEditModeChanged;
        if (buildingCanvas != null) buildingCanvas.SetActive(true);
        if (infoPanel != null) infoPanel.Show(building, this);
    }

    protected override void OnDeselected()
    {
        EditModeManager.EditModeChanged -= OnEditModeChanged;
        if (buildingCanvas != null) buildingCanvas.SetActive(false);
        if (infoPanel != null) infoPanel.Hide();
    }

    private void OnEditModeChanged(bool editing)
    {
        if (editing) SelectionManager.Instance?.DeselectIf(this);
    }
}
