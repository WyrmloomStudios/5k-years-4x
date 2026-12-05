using UnityEngine;
using TMPro;

public class KingdomPowerDisplay : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI powerText;
    [SerializeField] private KingdomMarker marker;

    private void OnEnable()
    {
        WorldMapManager.OwnKingdomSpawned += SetKingdomMarker;

        KingdomMarker existing = WorldMapManager.Instance != null
            ? WorldMapManager.Instance.OwnKingdomMarker
            : null;
        if (existing != null) SetKingdomMarker(existing);
        else Refresh();
    }

    private void OnDisable()
    {
        WorldMapManager.OwnKingdomSpawned -= SetKingdomMarker;
    }

    public void SetKingdomMarker(KingdomMarker marker)
    {
        if (this.marker != null) this.marker.PowerChanged -= OnPowerChanged;

        this.marker = marker;
        if (marker == null) return;

        marker.PowerChanged += OnPowerChanged;
        Refresh();
    }

    private void OnPowerChanged(KingdomMarker changed) => Refresh();

    private void Refresh()
    {
        if (powerText == null) return;

        powerText.text = marker != null && marker.Data != null
            ? marker.Data.totalPower.ToString("N0")
            : "0";
    }

    private void OnDestroy()
    {
        if (marker != null) marker.PowerChanged -= OnPowerChanged;
    }
}
