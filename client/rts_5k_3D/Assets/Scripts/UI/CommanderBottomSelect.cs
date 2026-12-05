using System.Collections.Generic;
using System;
using UnityEngine;

public class CommanderBottomSelect : MonoBehaviour {
    [SerializeField] private CommanderSelectionCard commanderSelectionCardPrefab;
    [SerializeField] private Transform cardContainer;

    [Header("Sorting")]
    [Tooltip("Sort order for this panel's own overriding Canvas. Above MarchConfirmUI (100) so it covers the dialog that opened it, below FadeCanvas (999).")]
    [SerializeField] private int sortingOrder = 150;

    public IReadOnlyDictionary<string, CommanderSelectionCard> Cards => cards;
    private readonly Dictionary<string, CommanderSelectionCard> cards = new();

    private Action<KingdomCommander> selectionCallback;
    private bool initialized;
    private Dictionary<string, string> marchStatusByCommanderId = new Dictionary<string, string>();
    private int activityRequest;

    private void Awake() {
        UIUtils.EnsureOverridingCanvas(gameObject, sortingOrder);
        UIUtils.FitScrollContentHorizontally(cardContainer as RectTransform);

        if (GetComponent<CloseOnPointerOutside>() == null) gameObject.AddComponent<CloseOnPointerOutside>();
    }

    private void Start() {
        EnsureInitialized();

        if (selectionCallback == null) Close();
    }

    private void EnsureInitialized() {
        if (initialized) return;

        if (CommanderManager.Instance == null) {
            Debug.LogError("[CommanderBottomSelect] CommanderManager not found, cards cannot be built.");
            return;
        }

        initialized = true;

        CommanderManager.Instance.OnKingdomCommandersLoaded += BuildOrRefreshCards;
        CommanderManager.Instance.OnCommanderUnlocked += AddOrRefreshCard;
        CommanderManager.Instance.OnCommanderUpdated += OnCommanderUpdated;

        EnsureCardsExist(CommanderManager.Instance.KingdomCommanders);
    }

    private void OnDestroy() {
        if (CommanderManager.Instance == null) return;

        CommanderManager.Instance.OnKingdomCommandersLoaded -= BuildOrRefreshCards;
        CommanderManager.Instance.OnCommanderUnlocked -= AddOrRefreshCard;
        CommanderManager.Instance.OnCommanderUpdated -= OnCommanderUpdated;
    }

    private void OnCommanderUpdated(KingdomCommander commander) {
        RefreshCard(commander);
    }

    private void EnsureCardsExist(List<KingdomCommander> commanders) {
        foreach (KingdomCommander commander in commanders) {
            if (!cards.ContainsKey(commander.CommanderId)) AddOrRefreshCard(commander);
        }
    }

    private void BuildOrRefreshCards(List<KingdomCommander> commanders) {
        foreach (KingdomCommander commander in commanders) {
            AddOrRefreshCard(commander);
        }
    }

    private void AddOrRefreshCard(KingdomCommander commander) {
        if (!cards.ContainsKey(commander.CommanderId)) {
            CommanderSelectionCard card = Instantiate(commanderSelectionCardPrefab, cardContainer);
            card.Clicked += OnCardClicked;
            cards[commander.CommanderId] = card;
        }

        RefreshCard(commander);
    }

    private async void RefreshActivity() {
        int request = ++activityRequest;
        ActiveMarchesResponse response;
        try {
            response = await ApiClient.Instance.Get<ActiveMarchesResponse>("/marches");
        }
        catch (Exception exception) {
            Debug.LogWarning($"[CommanderBottomSelect] Could not load march activity: {exception.Message}");
            return;
        }
        if (this == null || request != activityRequest) return;

        Dictionary<string, string> statuses = new Dictionary<string, string>();
        foreach (ActiveMarchSummary march in response?.marches ?? Array.Empty<ActiveMarchSummary>()) {
            if (!string.IsNullOrEmpty(march.commander)) statuses[march.commander] = march.status;
            if (!string.IsNullOrEmpty(march.lieutenant)) statuses[march.lieutenant] = march.status;
        }
        marchStatusByCommanderId = statuses;
        foreach (KeyValuePair<string, CommanderSelectionCard> entry in cards) ApplyActivity(entry.Key, entry.Value);
    }

    private void ApplyActivity(string commanderId, CommanderSelectionCard card) {
        marchStatusByCommanderId.TryGetValue(commanderId, out string status);
        card.SetActivity(status);
    }

    private void OnCardClicked(KingdomCommander commander) {
        selectionCallback?.Invoke(commander);
        Close();
    }

    public bool RefreshCard(KingdomCommander commander) {
        if (!cards.TryGetValue(commander.CommanderId, out CommanderSelectionCard card)) return false;

        card.SetCommander(commander);
        ApplyActivity(commander.CommanderId, card);
        return true;
    }

    public void Open(Action<KingdomCommander> callback) {
        gameObject.SetActive(true);
        EnsureInitialized();
        selectionCallback = callback;
        RefreshActivity();
    }

    public void Close() {
        gameObject.SetActive(false);
        selectionCallback = null;
    }

    private void OnDisable() {
        selectionCallback = null;
    }
}
