using UnityEngine;
using UnityEngine.UI;
using TMPro;
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json;

public class MarchConfirmUI : MenuPanel
{
    [Header("UI References")]
    [SerializeField] public Button marchConfirmButton;
    [Tooltip("Row prefab containing exactly one Slider, one TMP_InputField, and one TextMeshProUGUI for the troop name. The script finds them via GetComponentInChildren so child order doesn't matter.")]
    [SerializeField] public GameObject troopRowPrefab;
    [SerializeField] public Transform troopRowContainer;
    [SerializeField] public TextMeshProUGUI commanderNameText;
    [SerializeField] public TextMeshProUGUI lieutenantNameText;
    [SerializeField] public Button cancelButton;
    [Tooltip("The Image on each slot's AddButton. Once a commander is picked it fades to transparent and stretches over the whole slot, so the portrait shows while the button still takes the clicks.")]
    [SerializeField] public Image commanderSelectButtonImage;
    [SerializeField] public Image lieutenantSelectButtonImage;
    [Tooltip("The AddButton's child label, hidden while a portrait fills the slot.")]
    [SerializeField] public GameObject commanderSelectButtonText;
    [SerializeField] public GameObject lieutenantSelectButtonText;
    [SerializeField] public Image commanderPortraitImage;
    [SerializeField] public Image lieutenantPortraitImage;

    [Header("Sorting")]
    [Tooltip("Sort order for this dialog's own overriding Canvas. Above the Core-scene HUD (50), below FadeCanvas (999) so screen transitions still cover it.")]
    [SerializeField] private int sortingOrder = 100;

    private Vector3 destination;
    private MarchGestureHandler.DropTarget drop;
    private Action onConfirm;
    private Action onCancel;
    private readonly Dictionary<Troop, int> selectedCounts = new Dictionary<Troop, int>();
    private CommanderBottomSelect commanderBottomSelect;
    private KingdomCommander selectedCommander;
    private KingdomCommander selectedLieutenant;
    private RectLayout commanderSelectButtonEmptyLayout;
    private RectLayout lieutenantSelectButtonEmptyLayout;


    private void Awake()
    {
        EnsureOwnSortingCanvas();

        if (commanderPortraitImage != null) commanderPortraitImage.gameObject.SetActive(true);
        if (lieutenantPortraitImage != null) lieutenantPortraitImage.gameObject.SetActive(true);

        if (commanderSelectButtonImage != null)
            commanderSelectButtonEmptyLayout = RectLayout.Capture(commanderSelectButtonImage.rectTransform);
        if (lieutenantSelectButtonImage != null)
            lieutenantSelectButtonEmptyLayout = RectLayout.Capture(lieutenantSelectButtonImage.rectTransform);

        ClearCommanderSelection();
    }

    private CommanderBottomSelect ResolveCommanderBottomSelect()
    {
        if (commanderBottomSelect != null) return commanderBottomSelect;

        commanderBottomSelect = FindAnyObjectByType<CommanderBottomSelect>(FindObjectsInactive.Include);
        if (commanderBottomSelect == null)
            Debug.LogError("[MarchConfirmUI] No CommanderBottomSelect in the scene — commanders cannot be chosen.");

        return commanderBottomSelect;
    }

    private void EnsureOwnSortingCanvas()
    {
        UIUtils.EnsureOverridingCanvas(gameObject, sortingOrder);
    }

    public void Init(
        Vector3 destination,
        MarchGestureHandler.DropTarget drop,
        Action onConfirm,
        Action onCancel,
        Troop[] troops
    )
    {
        this.destination = destination;
        this.drop = drop;
        this.onConfirm = onConfirm;
        this.onCancel = onCancel;

        ClearCommanderSelection();

        if (marchConfirmButton != null)
        {
            marchConfirmButton.onClick.RemoveListener(OnConfirm);
            marchConfirmButton.onClick.AddListener(OnConfirm);
        }

        if (cancelButton != null)
        {
            cancelButton.onClick.RemoveListener(OnCancel);
            cancelButton.onClick.AddListener(OnCancel);
        }

        BuildTroopSelection(troops);
        RefreshConfirmInteractable();

        Open();
    }

    private static void SetSlotPortrait(
        Image selectButtonImage,
        GameObject selectButtonText,
        Image portraitImage,
        Sprite portrait,
        RectLayout emptyLayout)
    {
        bool filled = portrait != null;

        if (portraitImage != null)
        {
            portraitImage.sprite = portrait;
            portraitImage.enabled = filled;
        }

        if (selectButtonText != null) selectButtonText.SetActive(!filled);

        if (selectButtonImage == null) return;

        Color color = selectButtonImage.color;
        color.a = filled ? 0f : 1f;
        selectButtonImage.color = color;

        if (filled) RectLayout.Stretch(selectButtonImage.rectTransform);
        else emptyLayout.ApplyTo(selectButtonImage.rectTransform);
    }

    private void ClearCommanderSelection()
    {
        selectedCommander = null;
        selectedLieutenant = null;

        SetSlotPortrait(commanderSelectButtonImage, commanderSelectButtonText, commanderPortraitImage,
            null, commanderSelectButtonEmptyLayout);
        SetSlotPortrait(lieutenantSelectButtonImage, lieutenantSelectButtonText, lieutenantPortraitImage,
            null, lieutenantSelectButtonEmptyLayout);
    }

    private void RefreshConfirmInteractable()
    {
        if (marchConfirmButton == null) return;

        bool hasTroops = selectedCounts.Any(kvp => kvp.Value > 0);
        marchConfirmButton.interactable = hasTroops && selectedCommander != null;
    }

    public void SetSelectedCommander(KingdomCommander commander) {
        selectedCommander = commander;
        SetSlotPortrait(commanderSelectButtonImage, commanderSelectButtonText, commanderPortraitImage,
            commander.GetCommanderPortrait(), commanderSelectButtonEmptyLayout);
        RefreshConfirmInteractable();
    }
    public void SetSelectedLieutenant(KingdomCommander lieutenant) {
        selectedLieutenant = lieutenant;
        SetSlotPortrait(lieutenantSelectButtonImage, lieutenantSelectButtonText, lieutenantPortraitImage,
            lieutenant.GetCommanderPortrait(), lieutenantSelectButtonEmptyLayout);
    }

    public void OpenCommanderBottomSelect() {
        ResolveCommanderBottomSelect()?.Open(SetSelectedCommander);
    }

    public void OpenLieutenantBottomSelect() {
        ResolveCommanderBottomSelect()?.Open(SetSelectedLieutenant);
    }

    private void OnDisable()
    {
        if (commanderBottomSelect != null) commanderBottomSelect.Close();
    }

    private async void OnConfirm()
    {
        var troopsForApi = selectedCounts
            .Where(kvp => kvp.Value > 0)
            .ToDictionary(kvp => kvp.Key.TroopId, kvp => kvp.Value);

        if (troopsForApi.Count == 0)
        {
            Debug.LogWarning("[MarchConfirmUI] No troops selected");
            return;
        }

        var commanderId = selectedCommander?.CommanderId;
        if (commanderId == null)
        {
            Debug.LogWarning("[MarchConfirmUI] No commander selected — a march requires a commander");
            return;
        }
        var lieutenantId = selectedLieutenant?.CommanderId;

        Debug.Log(("troopsForApi: " + JsonConvert.SerializeObject(troopsForApi)));
        Debug.Log("destination: " + destination);
        Debug.Log("drop: " + drop);

        marchConfirmButton.interactable = false;
        bool ok = await MarchManager.Instance.HandleMarchConfirmed(
            destination, drop, troopsForApi, commanderId, lieutenantId);

        if (ok) {
            CloseUI();
            onConfirm?.Invoke();
        } else {
            RefreshConfirmInteractable();
        }
    }

    private void OnCancel()
    {
        CloseUI();
        onCancel?.Invoke();
    }

    private void BuildTroopSelection(Troop[] troops)
    {
        if (troopRowContainer == null || troopRowPrefab == null) return;

        for (int i = troopRowContainer.childCount - 1; i >= 0; i--)
            Destroy(troopRowContainer.GetChild(i).gameObject);
        selectedCounts.Clear();

        if (troops == null) return;

        foreach (Troop troop in troops)
        {
            if (troop.Healthy <= 0) continue;
            GameObject row = Instantiate(troopRowPrefab, troopRowContainer);
            Slider slider = row.GetComponentInChildren<Slider>(includeInactive: true);
            TMP_InputField input = row.GetComponentInChildren<TMP_InputField>(includeInactive: true);
            TextMeshProUGUI nameLabel = row.GetComponentInChildren<TextMeshProUGUI>(includeInactive: true);

            if (slider == null || input == null)
            {
                Debug.LogError(
                    "[MarchConfirmUI] troopRowPrefab missing a Slider or TMP_InputField. " +
                    "Cannot bind row for " + troop.Name);
                continue;
            }

            if (nameLabel != null) nameLabel.text = troop.Name ?? troop.Type;

            slider.minValue = 0;
            slider.maxValue = troop.Healthy;
            slider.wholeNumbers = true;
            slider.SetValueWithoutNotify(0);
            input.SetTextWithoutNotify("0");
            selectedCounts[troop] = 0;

            slider.onValueChanged.AddListener(value => OnSliderChanged(troop, value, input));
            input.onEndEdit.AddListener(text => OnInputChanged(troop, text, slider, input));
        }
    }

    private void OnSliderChanged(Troop troop, float value, TMP_InputField input)
    {
        int count = Mathf.RoundToInt(value);
        selectedCounts[troop] = count;

        input.SetTextWithoutNotify(count.ToString());
        RefreshConfirmInteractable();
    }

    private void OnInputChanged(Troop troop, string text, Slider slider, TMP_InputField input)
    {
        int parsed = int.TryParse(text, out var n) ? n : 0;
        int clamped = Mathf.Clamp(parsed, 0, troop.Healthy);
        selectedCounts[troop] = clamped;

        slider.SetValueWithoutNotify(clamped);
        if (text != clamped.ToString())
            input.SetTextWithoutNotify(clamped.ToString());

        RefreshConfirmInteractable();
    }

    private void CloseUI() {
        ClearCommanderSelection();
        Close();
    }
}

public struct RectLayout
{
    public Vector2 AnchorMin;
    public Vector2 AnchorMax;
    public Vector2 AnchoredPosition;
    public Vector2 SizeDelta;

    public static RectLayout Capture(RectTransform rectTransform)
    {
        return new RectLayout
        {
            AnchorMin = rectTransform.anchorMin,
            AnchorMax = rectTransform.anchorMax,
            AnchoredPosition = rectTransform.anchoredPosition,
            SizeDelta = rectTransform.sizeDelta,
        };
    }

    public static void Stretch(RectTransform rectTransform)
    {
        rectTransform.anchorMin = Vector2.zero;
        rectTransform.anchorMax = Vector2.one;
        rectTransform.anchoredPosition = Vector2.zero;
        rectTransform.sizeDelta = Vector2.zero;
    }

    public void ApplyTo(RectTransform rectTransform)
    {
        rectTransform.anchorMin = AnchorMin;
        rectTransform.anchorMax = AnchorMax;
        rectTransform.anchoredPosition = AnchoredPosition;
        rectTransform.sizeDelta = SizeDelta;
    }
}

[System.Serializable]
public class MarchSentResponse
{
    public string marchId;
    public float travelSeconds;
    public string arrivesAt;
    public float marchSpeed;
    public float distance;
}
