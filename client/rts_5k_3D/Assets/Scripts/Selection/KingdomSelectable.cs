using UnityEngine;

public class KingdomSelectable : Selectable
{
    public KingdomMarker selectedKingdomMarker;

    [SerializeField] private KingdomInfoPanel infoPanel;

    private void Awake()
    {
        selectedKingdomMarker = GetComponent<KingdomMarker>();
        if (infoPanel != null && !IsSelected) infoPanel.Hide();
    }

    public void SetInfoPanel(KingdomInfoPanel panel)
    {
        infoPanel = panel;
        if (infoPanel != null && !IsSelected) infoPanel.Hide();
    }

    protected override void OnSelected()
    {
        if (selectedKingdomMarker != null) selectedKingdomMarker.PowerChanged += OnPowerChanged;
        if (infoPanel != null && selectedKingdomMarker?.Data != null)
            infoPanel.Show(selectedKingdomMarker.Data, selectedKingdomMarker.IsOwnKingdom);
    }

    protected override void OnDeselected()
    {
        if (selectedKingdomMarker != null) selectedKingdomMarker.PowerChanged -= OnPowerChanged;
        if (infoPanel != null) infoPanel.Hide();
    }

    private void OnPowerChanged(KingdomMarker marker)
    {
        if (infoPanel != null && marker?.Data != null) infoPanel.SetPower(marker.Data.totalPower);
    }
}
