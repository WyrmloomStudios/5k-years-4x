using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

public class AllianceBuildingSelectable : Selectable
{
    private AllianceBuildingMarker marker;
    private AllianceBuildingPanel panel;
    private float nextTick;
    private readonly List<string> ownMarchIds = new List<string>();
    private int ownTroopsTotal;
    private int detailRequest;

    private GameObject panelObject;

    private void Awake()
    {
        marker = GetComponent<AllianceBuildingMarker>();
    }

    private void ShowWorldPanel()
    {
        HideWorldPanel();
        GameObject prefab = AllianceBuildingManager.Instance?.PanelPrefab;
        if (prefab == null) return;
        panelObject = Instantiate(prefab);
        WorldSpacePanel worldPanel = panelObject.GetComponent<WorldSpacePanel>();
        if (worldPanel != null) worldPanel.AttachTo(transform);
        else panelObject.transform.SetParent(transform, false);
        BindPanel(panelObject);
    }

    private void HideWorldPanel()
    {
        if (panelObject != null) Destroy(panelObject);
        panelObject = null;
        panel = null;
    }

    private void BindPanel(GameObject panelInstance)
    {
        panel = panelInstance.GetComponent<AllianceBuildingPanel>();
        if (panel == null) return;
        panel.Bind(OnReinforceRequested, OnRecallRequested);
        if (marker?.Data != null) panel.SetData(marker.Data);
        panel.SetViewer(marker?.Data != null && marker.Data.IsOwnAlliance);
        panel.SetOwnGarrison(ownTroopsTotal, ownMarchIds.Count > 0);
    }

    private void OnReinforceRequested()
    {
        if (marker == null || string.IsNullOrEmpty(marker.BuildingId)) return;
        MarchConfirmUI confirmUi = UiManager.Instance?.marchConfirmUI;
        if (confirmUi == null)
        {
            Debug.LogError("[AllianceBuildingSelectable] MarchConfirmUI unavailable.");
            return;
        }
        MarchGestureHandler.DropTarget drop = new MarchGestureHandler.DropTarget { AllianceBuildingId = marker.BuildingId };
        confirmUi.gameObject.SetActive(true);
        confirmUi.Init(transform.position, drop, () => { }, () => { }, TroopManager.Instance.GetTroops());
    }

    protected override void OnSelected()
    {
        if (marker != null) marker.DataChanged += OnDataChanged;
        ShowWorldPanel();
        _ = RefreshGarrison();
    }

    protected override void OnDeselected()
    {
        if (marker != null) marker.DataChanged -= OnDataChanged;
        HideWorldPanel();
        detailRequest++;
    }

    private async Task RefreshGarrison()
    {
        if (marker?.Data == null || !marker.Data.IsOwnAlliance) return;
        int request = ++detailRequest;
        try
        {
            AllianceBuildingDetailResponse detail =
                await ApiClient.Instance.Get<AllianceBuildingDetailResponse>($"/alliance-buildings/{marker.BuildingId}");
            if (this == null || request != detailRequest || detail?.garrison == null) return;

            string kingdomId = AuthManager.Instance?.KingdomId;
            ownMarchIds.Clear();
            int ownTroops = 0;
            foreach (AllianceBuildingGarrisonEntry entry in detail.garrison)
            {
                if (entry == null || entry.kingdomId != kingdomId) continue;
                ownMarchIds.Add(entry.marchId);
                ownTroops += entry.troops;
            }
            ownTroopsTotal = ownTroops;
            panel?.SetOwnGarrison(ownTroops, ownMarchIds.Count > 0);
        }
        catch (System.Exception exception)
        {
            Debug.LogWarning($"[AllianceBuildingSelectable] Garrison fetch failed: {exception.Message}");
        }
    }

    private async void OnRecallRequested()
    {
        if (ownMarchIds.Count == 0) return;
        panel?.SetBusy(true);
        try
        {
            foreach (string marchId in new List<string>(ownMarchIds))
            {
                await ApiClient.Instance.Post($"/marches/{marchId}/recall", new { });
            }
            ownMarchIds.Clear();
            ownTroopsTotal = 0;
            panel?.SetOwnGarrison(0, false);
        }
        catch (System.Exception exception)
        {
            Debug.LogError($"[AllianceBuildingSelectable] Recall failed: {exception.Message}");
        }
        finally
        {
            panel?.SetBusy(false);
            _ = RefreshGarrison();
        }
    }

    private void Update()
    {
        if (!IsSelected || panel == null) return;
        if (Time.time < nextTick) return;
        nextTick = Time.time + 0.5f;
        panel.Tick(ServerClock.UtcNow);
    }

    private void OnDataChanged(AllianceBuildingData data)
    {
        panel?.SetData(data);
        _ = RefreshGarrison();
    }
}
