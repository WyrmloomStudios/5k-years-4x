using UnityEngine;

public class NodeSelectable : Selectable
{
    public NodeMarker selectedNodeMarker;

    private NodeInfoPanel infoPanel;
    private SelectionRing ring;

    private void Awake()
    {
        selectedNodeMarker = GetComponent<NodeMarker>();
        ring = GetComponentInChildren<SelectionRing>(true);
        if (selectedNodeMarker != null) selectedNodeMarker.OccupancyChanged += RefreshRingStance;
        RefreshRingStance();
    }

    private void OnDestroy()
    {
        if (selectedNodeMarker != null) selectedNodeMarker.OccupancyChanged -= RefreshRingStance;
    }

    private void RefreshRingStance()
    {
        if (ring == null) return;
        NodeData data = selectedNodeMarker?.Data;
        if (data == null || string.IsNullOrEmpty(data.occupantKingdomId))
        {
            ring.SetStance(SelectionRing.Stance.Neutral);
            return;
        }
        bool own = data.occupantKingdomId == AuthManager.Instance?.KingdomId;
        ring.SetStance(SelectionRing.StanceFor(own));
    }

    public void SetInfoPanel(NodeInfoPanel panel)
    {
        infoPanel = panel;
        if (infoPanel != null && !IsSelected) infoPanel.Hide();
    }

    protected override void OnSelected()
    {
        if (selectedNodeMarker != null)
        {
            selectedNodeMarker.DataChanged += RefreshResource;
            selectedNodeMarker.OccupancyChanged += RefreshOccupant;
        }
        if (infoPanel != null && selectedNodeMarker?.Data != null)
        {
            infoPanel.Show(selectedNodeMarker.Data, OccupantText(selectedNodeMarker.Data));
        }
    }

    protected override void OnDeselected()
    {
        if (selectedNodeMarker != null)
        {
            selectedNodeMarker.DataChanged -= RefreshResource;
            selectedNodeMarker.OccupancyChanged -= RefreshOccupant;
        }
        if (infoPanel != null) infoPanel.Hide();
    }

    private void RefreshResource(NodeResourceData resource)
    {
        if (infoPanel != null) infoPanel.SetResource(resource);
    }

    private void RefreshOccupant()
    {
        if (infoPanel != null && selectedNodeMarker?.Data != null) infoPanel.SetOccupant(OccupantText(selectedNodeMarker.Data));
    }

    private static string OccupantText(NodeData nodeData)
    {
        string occupantKingdomId = nodeData.occupantKingdomId;
        if (string.IsNullOrEmpty(occupantKingdomId)) return "Unoccupied";
        if (occupantKingdomId == AuthManager.Instance?.KingdomId) return "Occupied by you";

        string occupantName = !string.IsNullOrEmpty(nodeData.occupantPlayerName)
            ? nodeData.occupantPlayerName
            : nodeData.occupantKingdomName;
        return string.IsNullOrEmpty(occupantName) ? "Occupied" : $"Occupied by {occupantName}";
    }
}
