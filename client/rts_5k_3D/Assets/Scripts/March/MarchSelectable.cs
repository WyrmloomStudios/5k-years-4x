using UnityEngine;

[RequireComponent(typeof(MarchPathIndicator))]
public class MarchSelectable : Selectable
{
    private MarchMarker marker;

    private MarchMarker Marker =>
        marker != null ? marker : marker = GetComponent<MarchMarker>();

    public string MarchId => Marker != null ? Marker.MarchId : null;

    protected override void InjectPanelDetails(GameObject panelInstance) {
        Debug.Log($"[{GetType().Name}] Injecting panel details for {MarchId}");
    }
}
