using UnityEngine;
using UnityEngine.UI;
using TMPro;
using System.Collections.Generic;
using Cysharp.Threading.Tasks;

public class MailPanel : MonoBehaviour
{

    [SerializeField] private Mail mailPrefab;
    [SerializeField] private Transform mailContainer;
    [SerializeField] private GameObject mailContainerParent;
    [SerializeField] private GameObject categoryButtonsContainer;
    [SerializeField] private GameObject categoryButtonPrefab;
    [SerializeField] private MailDetail mailDetail;

    private static readonly string[] Categories =
        { "war", "alliance", "diplomacy", "kingdom", "trade", "system", MailManager.FavoriteFilter };

    private readonly List<Mail> spawnedRows = new List<Mail>();
    private string selectedMailId;
    private bool subscribed;
    private bool initialized;
    private bool selectFirstOnLoad;
    private int selectionRequest;

    public void Awake()
    {
        InitializeCategories();
    }

    private void OnEnable()
    {
        ApplyVisibility();
        SubscribeWhenReady().Forget();
    }

    private async UniTaskVoid SubscribeWhenReady()
    {
        await UniTask.WaitUntil(() => MailManager.instance != null);

        if (!isActiveAndEnabled || subscribed) return;

        MailManager.instance.OnMailLoaded += RenderMail;
        MailManager.instance.OnMailReceived += OnMailReceived;
        MailManager.instance.OnMailRemoved += OnMailRemoved;
        MailManager.instance.OnMailUpdated += OnMailUpdated;
        subscribed = true;

        RenderMail(MailManager.instance.Mail);

        if (!initialized)
        {
            initialized = true;
            gameObject.SetActive(false);
            return;
        }

        selectFirstOnLoad = true;
        MailManager.instance.FetchMail().Forget();
    }

    private void OnDisable()
    {
        selectFirstOnLoad = false;
        selectionRequest++;
        if (!subscribed || MailManager.instance == null) return;

        MailManager.instance.OnMailLoaded -= RenderMail;
        MailManager.instance.OnMailReceived -= OnMailReceived;
        MailManager.instance.OnMailRemoved -= OnMailRemoved;
        MailManager.instance.OnMailUpdated -= OnMailUpdated;
        subscribed = false;
    }

    public void Refresh()
    {
        MailManager.instance?.FetchMail(MailManager.instance.CategoryFilter).Forget();
    }

    public void InitializeCategories()
    {
        if (categoryButtonsContainer == null || categoryButtonPrefab == null) return;

        CreateCategoryButton("All", null);
        foreach (string category in Categories)
            CreateCategoryButton(category, category);
    }

    private void CreateCategoryButton(string label, string category)
    {
        GameObject go = Instantiate(categoryButtonPrefab, categoryButtonsContainer.transform);

        TextMeshProUGUI text = go.GetComponentInChildren<TextMeshProUGUI>();
        if (text != null) text.text = label;

        Button button = go.GetComponent<Button>();
        if (button != null)
            button.onClick.AddListener(() =>
            {
                selectionRequest++;
                MailManager.instance?.FetchMail(category).Forget();
            });
    }

    public void InitializeMails()
    {
        MailManager.instance?.FetchMail().Forget();
    }

    public async void SelectMail(string mailId)
    {
        if (string.IsNullOrEmpty(mailId) || MailManager.instance == null) return;

        int request = ++selectionRequest;
        MailDetailDto detail = await MailManager.instance.OpenMail(mailId);
        if (this == null || !isActiveAndEnabled || detail == null || request != selectionRequest) return;
        if (!spawnedRows.Exists(row => row != null && row.MailId == mailId)) return;

        selectedMailId = mailId;
        ApplyVisibility();
        RefreshRowSelection();
        mailDetail.InjectDetails(detail);
    }

    public void ClearSelection()
    {
        selectionRequest++;
        selectedMailId = null;
        ApplyVisibility();
        RefreshRowSelection();
    }

    private void RefreshRowSelection()
    {
        foreach (Mail row in spawnedRows)
            if (row != null) row.SetSelected(row.MailId != null && row.MailId == selectedMailId);
    }

    private void ApplyVisibility()
    {
        GameObject containerRoot = mailContainerParent != null
            ? mailContainerParent
            : (mailContainer != null ? mailContainer.gameObject : null);

        if (containerRoot != null) containerRoot.SetActive(spawnedRows.Count > 0);
        if (mailDetail != null) mailDetail.gameObject.SetActive(selectedMailId != null);
    }

    private void RenderMail(List<MailDto> mail)
    {
        ClearRows();

        bool favoriteView = MailManager.instance != null
            && MailManager.instance.CategoryFilter == MailManager.FavoriteFilter;

        bool selectionStillListed = false;

        foreach (MailDto dto in mail)
        {
            if (favoriteView && !dto.IsFavorite) continue;

            Mail row = Instantiate(mailPrefab, mailContainer);
            row.Init(dto, this);
            spawnedRows.Add(row);

            if (dto.Id == selectedMailId) selectionStillListed = true;
        }

        if (!selectionStillListed) selectedMailId = null;

        ApplyVisibility();
        RefreshRowSelection();
        SelectFirstIfOpening();
    }

    private void SelectFirstIfOpening()
    {
        if (!selectFirstOnLoad || spawnedRows.Count == 0) return;
        if (MailManager.instance == null || !string.IsNullOrEmpty(MailManager.instance.CategoryFilter)) return;
        selectFirstOnLoad = false;
        SelectMail(spawnedRows[0].MailId);
    }

    private void OnMailReceived(MailDto dto) => RenderMail(MailManager.instance.Mail);
    private void OnMailRemoved(string mailId) => RenderMail(MailManager.instance.Mail);
    private void OnMailUpdated(MailDto dto) => RenderMail(MailManager.instance.Mail);

    private void ClearRows()
    {
        foreach (Mail row in spawnedRows)
            if (row != null) Destroy(row.gameObject);
        spawnedRows.Clear();
    }
}
