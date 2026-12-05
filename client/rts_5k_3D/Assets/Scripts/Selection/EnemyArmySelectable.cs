using UnityEngine;

public class EnemyArmySelectable : Selectable
{
    public NpcMarker selectedNpcMarker;

    [SerializeField] private NpcInfoPanel infoPanel;

    private void Awake()
    {
        selectedNpcMarker = GetComponent<NpcMarker>();
        if (infoPanel != null && !IsSelected) infoPanel.Hide();
    }

    protected override void OnSelected()
    {
        if (infoPanel != null && selectedNpcMarker != null) infoPanel.Show(selectedNpcMarker);
    }

    protected override void OnDeselected()
    {
        if (infoPanel != null) infoPanel.Hide();
    }
}
