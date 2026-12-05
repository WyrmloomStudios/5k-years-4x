using System;
using UnityEngine;
using UnityEngine.UI;

public class AlliancePage : MenuPanel
{
    [Header("Navigation")]
    [SerializeField] private PageNavigator navigator;
    [Tooltip("Ids of the navigator pages this panel drives from alliance state.")]
    [SerializeField] private string joinPageId = "JoinPage";
    [SerializeField] private string createPageId = "CreatePage";
    [SerializeField] private string activePageId = "ActiveAlliancePage";

    [Header("References")]
    [SerializeField] private Button closeButton;

    private void OnEnable()
    {
        Open();

        AllianceManager.Instance.AllianceChanged += OnAllianceChanged;
        closeButton.onClick.AddListener(OnCloseButtonClicked);

        ShowStartPage();
        RefreshAlliance();
    }

    private void OnDisable()
    {
        AllianceManager.Instance.AllianceChanged -= OnAllianceChanged;
        closeButton.onClick.RemoveListener(OnCloseButtonClicked);
    }

    public void OnCloseButtonClicked()
    {
        Close();
    }

    private void OnAllianceChanged(AllianceDto alliance)
    {
        bool isShowingAlliance = navigator != null && navigator.CurrentPageId == activePageId;
        if (isShowingAlliance == (alliance != null)) return;

        ShowStartPage();
    }

    private async void RefreshAlliance()
    {
        try
        {
            await AllianceManager.Instance.FetchMine();
        }
        catch (Exception exception)
        {
            Debug.LogError($"[AlliancePage] Alliance refresh failed: {exception.Message}");
        }
    }

    private void ShowStartPage()
    {
        if (navigator == null)
        {
            Debug.LogError("[AlliancePage] No PageNavigator assigned.");
            return;
        }

        if (AllianceManager.Instance.IsInAlliance) navigator.ShowPage(activePageId);
        else navigator.ShowHome();
    }

    public void ShowBranchPage() => navigator?.ShowHome();

    public void ShowJoinAlliancePage() => navigator?.ShowPage(joinPageId);

    public void ShowCreateAlliancePage() => navigator?.ShowPage(createPageId);

    public void ShowActiveAlliancePage() => navigator?.ShowPage(activePageId);
}
