using System;
using Cysharp.Threading.Tasks;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class CommanderUnlockPanel : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private GameObject root;
    [SerializeField] private Button unlockButton;
    [SerializeField] private TextMeshProUGUI costText;
    [SerializeField] private TextMeshProUGUI medalNameText;
    [SerializeField] private Image medalIcon;
    [SerializeField] private TextMeshProUGUI errorText;

    [Header("Colors")]
    [SerializeField] private Color affordableColor = Color.white;
    [SerializeField] private Color shortColor = new Color(0.9f, 0.3f, 0.3f);

    private string commanderId;
    private CommanderMedalCosts cost;
    private bool isSubmitting;
    private int requestVersion;

    private GameObject Root => root != null ? root : gameObject;

    private void Awake()
    {
        if (unlockButton != null) unlockButton.onClick.AddListener(OnUnlockClicked);
    }

    private void OnEnable()
    {
        Inventory.OnInventoryChanged += OnInventoryChanged;
    }

    private void OnDisable()
    {
        Inventory.OnInventoryChanged -= OnInventoryChanged;
    }

    private void OnInventoryChanged()
    {
        if (isSubmitting || string.IsNullOrEmpty(commanderId)) return;
        if (!Root.activeInHierarchy) return;
        requestVersion++;
        LoadCost(commanderId, requestVersion).Forget();
    }

    public void Show(CommanderDetailPageData commander)
    {
        requestVersion++;
        commanderId = commander?.CommanderId;
        cost = null;
        ShowError(null);

        bool owned = !string.IsNullOrEmpty(commander?.Id);
        if (commander == null || owned)
        {
            Root.SetActive(false);
            return;
        }

        Root.SetActive(true);
        RenderLoading();
        LoadCost(commanderId, requestVersion).Forget();
    }

    private async UniTaskVoid LoadCost(string id, int version)
    {
        try
        {
            CommanderMedalCosts result = await CommanderManager.Instance.GetMedalCosts(id);
            if (this == null || version != requestVersion) return;

            cost = result;
            Render();
        }
        catch (Exception exception)
        {
            if (this == null || version != requestVersion) return;
            Debug.LogError($"[CommanderUnlockPanel] Cost lookup failed for {id}: {exception}");
            RenderUnavailable("Could not load the unlock cost.");
        }
    }

    private void RenderLoading()
    {
        if (costText != null) costText.text = "…";
        if (medalNameText != null) medalNameText.text = "";
        if (unlockButton != null) unlockButton.interactable = false;
    }

    private void RenderUnavailable(string message)
    {
        if (costText != null) costText.text = "";
        if (medalNameText != null) medalNameText.text = "";
        if (unlockButton != null) unlockButton.interactable = false;
        ShowError(message);
    }

    private void Render()
    {
        if (cost == null || !cost.HasMedal || cost.Medal == null)
        {
            RenderUnavailable("This commander can't be unlocked with medals.");
            return;
        }

        CommanderMedal medal = cost.Medal;

        if (costText != null)
        {
            costText.text = $"{UIUtils.FormatNumberComma(medal.Owned)} / {UIUtils.FormatNumberComma(medal.UnlockCost)}";
            costText.color = cost.CanAffordUnlock ? affordableColor : shortColor;
        }
        if (medalNameText != null) medalNameText.text = medal.Name;
        if (unlockButton != null) unlockButton.interactable = cost.CanAffordUnlock && !isSubmitting;

        if (medalIcon != null && !string.IsNullOrEmpty(medal.IconKey))
        {
            AddressableLoader.For(gameObject).LoadSprite(medal.IconKey, sprite =>
            {
                if (medalIcon != null) medalIcon.sprite = sprite;
            }, "medalIcon");
        }
    }

    private async void OnUnlockClicked()
    {
        if (isSubmitting || cost == null || !cost.CanAffordUnlock || string.IsNullOrEmpty(commanderId)) return;

        string id = commanderId;
        SetSubmitting(true);
        ShowError(null);

        try
        {
            await CommanderManager.Instance.UnlockCommander(id);
        }
        catch (ApiException exception)
        {
            if (this == null) return;
            ShowError(DescribeError(exception));
            if (id == commanderId) LoadCost(id, requestVersion).Forget();
        }
        catch (Exception exception)
        {
            if (this == null) return;
            Debug.LogError($"[CommanderUnlockPanel] Unlock failed for {id}: {exception}");
            ShowError("Could not reach the server. Try again.");
        }
        finally
        {
            if (this != null) SetSubmitting(false);
        }
    }

    private static string DescribeError(ApiException error)
    {
        switch (error.ErrorCode)
        {
            case "NOT_ENOUGH_MEDALS": return "Not enough medals.";
            case "ALREADY_UNLOCKED": return "You already have this commander.";
            case "COMMANDER_NOT_UNLOCKABLE": return "This commander can't be unlocked with medals.";
            default: return "Could not unlock the commander. Try again.";
        }
    }

    private void SetSubmitting(bool submitting)
    {
        isSubmitting = submitting;
        if (unlockButton != null) unlockButton.interactable = !submitting && cost != null && cost.CanAffordUnlock;
    }

    private void ShowError(string message)
    {
        if (errorText == null) return;
        errorText.gameObject.SetActive(!string.IsNullOrEmpty(message));
        errorText.text = message ?? "";
    }
}
