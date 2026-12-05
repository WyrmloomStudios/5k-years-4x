using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;

[RequireComponent(typeof(UIDocument))]
public class ChatWindow : MonoBehaviour
{
    public static ChatWindow Instance { get; private set; }

    [SerializeField] private int maxRows = 150;
    [SerializeField] private int maxLength = 500;
    [SerializeField] private float sendCooldownSeconds = 1f;
    [SerializeField] private float slideSeconds = 0.3f;

    private const float BottomThresholdPixels = 24f;
    private static readonly string[] Channels = { "kingdom", "alliance", "player" };

    private class RowView
    {
        public ChatEntry Entry;
        public VisualElement Element;
    }

    private UIDocument document;
    private VisualElement root;
    private VisualElement window;
    private Label title;
    private ScrollView log;
    private Label empty;
    private Button newMessagesButton;
    private VisualElement replyBar;
    private Label replyText;
    private Label status;
    private TextField input;
    private Label counter;
    private Button sendButton;
    private readonly Dictionary<string, Button> tabButtons = new Dictionary<string, Button>();
    private readonly Dictionary<string, Label> badges = new Dictionary<string, Label>();
    private readonly List<RowView> rows = new List<RowView>();
    private readonly HashSet<string> loadingHistory = new HashSet<string>();

    private string activeChannel = "kingdom";
    private ChatEntry replyTo;
    private string whisperTargetId;
    private string whisperTargetName;
    private float lastSentAt = -10f;
    private int unseenWhileScrolledUp;
    private bool subscribed;
    private bool followBottom = true;
    private VisualElement boundRoot;
    private IVisualElementScheduledItem hideAfterSlide;

    public bool IsOpen { get; private set; }

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;
        document = GetComponent<UIDocument>();
    }

    private void OnEnable()
    {
        VisualElement currentRoot = document.rootVisualElement?.Q<VisualElement>("chat-root");
        if (currentRoot == null) return;
        if (currentRoot != boundRoot) BindTree();
        IsOpen = false;
        window.RemoveFromClassList("open");
        root.style.display = DisplayStyle.None;
    }

    private void OnDisable()
    {
        if (IsOpen)
        {
            IsOpen = false;
            ChatStore.Instance.SetReadingChannel(null);
        }
        Unsubscribe();
    }

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    private void BindTree()
    {
        VisualElement tree = document.rootVisualElement;
        tree.pickingMode = PickingMode.Ignore;
        root = tree.Q<VisualElement>("chat-root");
        boundRoot = root;
        window = root.Q<VisualElement>("window");
        title = root.Q<Label>("title");
        log = root.Q<ScrollView>("log");
        empty = root.Q<Label>("empty");
        newMessagesButton = root.Q<Button>("new-messages");
        replyBar = root.Q<VisualElement>("reply-bar");
        replyText = root.Q<Label>("reply-text");
        status = root.Q<Label>("status");
        input = root.Q<TextField>("input");
        counter = root.Q<Label>("counter");
        sendButton = root.Q<Button>("send");
        title.enableRichText = false;
        replyText.enableRichText = false;

        tabButtons.Clear();
        badges.Clear();
        foreach (string channel in Channels)
        {
            Button tab = root.Q<Button>($"tab-{channel}");
            Label badge = root.Q<Label>($"badge-{channel}");
            if (tab == null) continue;
            string captured = channel;
            tab.clicked += () => OnTabClicked(captured);
            tabButtons[channel] = tab;
            if (badge != null) badges[channel] = badge;
        }

        root.RegisterCallback<PointerDownEvent>(OnRootPointerDown);
        root.Q<Button>("close").clicked += Close;
        sendButton.clicked += Send;
        newMessagesButton.clicked += JumpToBottom;
        root.Q<Button>("cancel-reply").clicked += ClearReply;
        input.maxLength = maxLength;
        input.RegisterValueChangedCallback(_ => RefreshCounter());
        input.RegisterCallback<KeyDownEvent>(OnInputKeyDown, TrickleDown.TrickleDown);
        log.contentContainer.RegisterCallback<GeometryChangedEvent>(OnLogGeometryChanged);
        log.verticalScroller.valueChanged += OnScrolled;
    }

    public void Open()
    {
        if (root == null) return;
        hideAfterSlide?.Pause();
        IsOpen = true;
        ApplySafeArea();
        root.style.display = DisplayStyle.Flex;
        Subscribe();
        SetStatus(null);
        ShowChannel(activeChannel);
        root.schedule.Execute(() => window.AddToClassList("open"));
        input.schedule.Execute(() => input.Focus()).ExecuteLater(50);
    }

    public void Close()
    {
        if (root == null || !IsOpen) return;
        IsOpen = false;
        Unsubscribe();
        ChatStore.Instance.SetReadingChannel(null);
        window.RemoveFromClassList("open");
        hideAfterSlide = root.schedule.Execute(() => root.style.display = DisplayStyle.None)
            .StartingIn((long)(slideSeconds * 1000f));
    }

    public void Toggle()
    {
        if (IsOpen) Close();
        else Open();
    }

    private void OnRootPointerDown(PointerDownEvent evt)
    {
        if (evt.target == root) Close();
    }

    private void ApplySafeArea()
    {
        Rect safe = Screen.safeArea;
        IPanel panel = root.panel;
        if (panel == null) return;
        Vector2 min = RuntimePanelUtils.ScreenToPanel(panel, new Vector2(safe.xMin, Screen.height - safe.yMax));
        Vector2 max = RuntimePanelUtils.ScreenToPanel(panel, new Vector2(safe.xMax, Screen.height - safe.yMin));
        Vector2 panelSize = RuntimePanelUtils.ScreenToPanel(panel, new Vector2(Screen.width, Screen.height));
        root.style.paddingLeft = Mathf.Max(16f, min.x + 8f);
        root.style.paddingTop = Mathf.Max(16f, min.y + 8f);
        root.style.paddingRight = Mathf.Max(16f, panelSize.x - max.x + 8f);
        root.style.paddingBottom = Mathf.Max(16f, panelSize.y - max.y + 8f);
    }

    private void Subscribe()
    {
        if (subscribed) return;
        subscribed = true;
        ChatStore store = ChatStore.Instance;
        store.MessageAdded += OnMessageAdded;
        store.MessageChanged += OnMessageChanged;
        store.ChannelReset += OnChannelReset;
        store.UnreadChanged += OnUnreadChanged;
        if (AllianceManager.Instance != null) AllianceManager.Instance.AllianceChanged += OnAllianceChanged;
    }

    private void Unsubscribe()
    {
        if (!subscribed) return;
        subscribed = false;
        ChatStore store = ChatStore.Instance;
        store.MessageAdded -= OnMessageAdded;
        store.MessageChanged -= OnMessageChanged;
        store.ChannelReset -= OnChannelReset;
        store.UnreadChanged -= OnUnreadChanged;
        if (AllianceManager.Instance != null) AllianceManager.Instance.AllianceChanged -= OnAllianceChanged;
    }

    private void OnTabClicked(string channel)
    {
        if (channel == "player")
        {
            whisperTargetId = null;
            whisperTargetName = null;
        }
        ShowChannel(channel);
    }

    public void ShowChannel(string channel)
    {
        if (channel == "alliance" && !(AllianceManager.Instance?.IsInAlliance ?? false))
        {
            SetStatus("Join an alliance to use alliance chat.");
            channel = "kingdom";
        }
        activeChannel = channel;
        ChatStore.Instance.SetReadingChannel(channel, channel == "player" ? whisperTargetId : null);
        ClearReply();
        RefreshTabs();
        RefreshTitle();
        RebuildRows();
        JumpToBottom();
        EnsureHistory(channel);
    }

    private void RefreshTitle()
    {
        switch (activeChannel)
        {
            case "alliance":
                AllianceDto alliance = AllianceManager.Instance?.CurrentAlliance;
                title.text = alliance != null ? $"[{alliance.Tag}] {alliance.Name}" : "Alliance";
                break;
            case "player":
                title.text = string.IsNullOrEmpty(whisperTargetName) ? "Whispers" : $"Whisper · {whisperTargetName}";
                break;
            default:
                title.text = "Kingdom";
                break;
        }
    }

    private void RefreshTabs()
    {
        bool inAlliance = AllianceManager.Instance?.IsInAlliance ?? false;
        foreach (string channel in Channels)
        {
            if (!tabButtons.TryGetValue(channel, out Button tab)) continue;
            bool active = channel == activeChannel;
            tab.EnableInClassList("active", active);
            tab.SetEnabled(channel != "alliance" || inAlliance);
            if (badges.TryGetValue(channel, out Label badge))
            {
                int unread = ChatStore.Instance.Unread(channel);
                badge.text = unread > 99 ? "99+" : unread.ToString();
                badge.style.display = !active && unread > 0 ? DisplayStyle.Flex : DisplayStyle.None;
            }
        }
    }

    private void OnUnreadChanged(string channel, int count) => RefreshTabs();

    private void OnAllianceChanged(AllianceDto alliance)
    {
        RefreshTabs();
        if (activeChannel == "alliance" && alliance == null) ShowChannel("kingdom");
        else RefreshTitle();
    }

    private async void EnsureHistory(string channel)
    {
        ChatStore store = ChatStore.Instance;
        string historyKey = channel;
        string query = $"/chat?channel={channel}&limit=100";
        if (channel == "alliance")
        {
            string allianceId = AllianceManager.Instance?.CurrentAlliance?.Id;
            if (string.IsNullOrEmpty(allianceId)) return;
            historyKey = $"alliance:{allianceId}";
            query += $"&allianceId={allianceId}";
        }
        else if (channel == "player")
        {
            if (string.IsNullOrEmpty(whisperTargetId)) return;
            historyKey = $"player:{whisperTargetId}";
            query += $"&withPlayerId={whisperTargetId}";
        }
        if (ApiClient.Instance == null || store.HasLoadedHistory(historyKey) || !loadingHistory.Add(historyKey)) return;

        try
        {
            ChatHistoryMessage response = await ApiClient.Instance.Get<ChatHistoryMessage>(query);
            if (response?.messages == null) return;
            store.MarkHistoryLoaded(historyKey);
            string me = AuthManager.Instance?.PlayerId;
            foreach (ChatMessage message in response.messages)
            {
                store.Add(ChatStore.FromMessage(message, me));
            }
            if (this != null && IsOpen && channel == activeChannel)
            {
                RebuildRows();
                JumpToBottom();
            }
        }
        catch (Exception exception)
        {
            Debug.LogWarning($"[ChatWindow] History load failed for {channel}: {exception.Message}");
        }
        finally
        {
            loadingHistory.Remove(historyKey);
        }
    }

    private bool Visible(ChatEntry entry)
    {
        if (entry.Channel != activeChannel) return false;
        if (entry.IsSystem) return true;
        if (activeChannel == "player" && !string.IsNullOrEmpty(whisperTargetId))
        {
            return entry.SenderId == whisperTargetId || entry.ScopeId == whisperTargetId;
        }
        if (activeChannel == "alliance")
        {
            string allianceId = AllianceManager.Instance?.CurrentAlliance?.Id;
            return string.IsNullOrEmpty(entry.ScopeId) || entry.ScopeId == allianceId;
        }
        return true;
    }

    private string NameOfPlayer(string playerId)
    {
        foreach (ChatEntry entry in ChatStore.Instance.Messages("player"))
        {
            if (entry.SenderId == playerId && !string.IsNullOrEmpty(entry.SenderName)) return entry.SenderName;
        }
        return "player";
    }

    private void RebuildRows()
    {
        log.contentContainer.Clear();
        rows.Clear();

        List<ChatEntry> visible = new List<ChatEntry>();
        foreach (ChatEntry entry in ChatStore.Instance.Messages(activeChannel))
        {
            if (Visible(entry)) visible.Add(entry);
        }
        int start = Mathf.Max(0, visible.Count - maxRows);
        for (int index = start; index < visible.Count; index++) AppendRow(visible[index]);
        empty.style.display = rows.Count == 0 ? DisplayStyle.Flex : DisplayStyle.None;
        unseenWhileScrolledUp = 0;
        RefreshNewMessagesPill();
    }

    private void OnMessageAdded(ChatEntry entry)
    {
        if (!IsOpen || !Visible(entry)) return;
        bool wasAtBottom = followBottom;
        int unseen = unseenWhileScrolledUp;
        if (ChatStore.Instance.IsLast(entry))
        {
            AppendRow(entry);
            while (rows.Count > maxRows)
            {
                rows[0].Element.RemoveFromHierarchy();
                rows.RemoveAt(0);
            }
        }
        else
        {
            RebuildRows();
        }
        empty.style.display = DisplayStyle.None;
        if (wasAtBottom || entry.IsOwn) JumpToBottom();
        else
        {
            unseenWhileScrolledUp = unseen + 1;
            RefreshNewMessagesPill();
        }
    }

    private void OnMessageChanged(ChatEntry entry)
    {
        foreach (RowView row in rows)
        {
            if (row.Entry == entry) FillRow(row.Element, entry);
        }
    }

    private void OnChannelReset(string channel)
    {
        if (channel == null || channel == activeChannel) RebuildRows();
    }

    private void AppendRow(ChatEntry entry)
    {
        VisualElement element = new VisualElement();
        element.AddToClassList("row");
        FillRow(element, entry);
        log.contentContainer.Add(element);
        rows.Add(new RowView { Entry = entry, Element = element });
    }

    private void FillRow(VisualElement element, ChatEntry entry)
    {
        element.Clear();
        element.EnableInClassList("own", entry.IsOwn);
        element.EnableInClassList("system", entry.IsSystem);

        if (!entry.IsSystem)
        {
            Label avatar = new Label(string.IsNullOrEmpty(entry.SenderName) ? "?" : entry.SenderName.Substring(0, 1).ToUpperInvariant());
            avatar.AddToClassList("avatar");
            avatar.style.backgroundColor = AvatarColor(entry.SenderName);
            element.Add(avatar);
        }

        VisualElement texts = new VisualElement();
        texts.AddToClassList("texts");
        element.Add(texts);

        if (!entry.IsSystem)
        {
            VisualElement head = new VisualElement();
            head.AddToClassList("head");
            texts.Add(head);

            Label name = new Label(entry.SenderName);
            name.enableRichText = false;
            name.AddToClassList("name");
            if (!entry.IsOwn && !string.IsNullOrEmpty(entry.SenderId))
            {
                name.AddToClassList("clickable");
                name.RegisterCallback<ClickEvent>(_ => BeginWhisper(entry));
            }
            head.Add(name);

            if (!string.IsNullOrEmpty(entry.SenderTag))
            {
                Label tag = new Label($"[{entry.SenderTag}]");
                tag.AddToClassList("tag");
                head.Add(tag);
            }

            Label time = new Label(entry.CreatedAt.ToLocalTime().ToString("HH:mm"));
            time.AddToClassList("time");
            head.Add(time);

            VisualElement spacer = new VisualElement();
            spacer.AddToClassList("spacer");
            head.Add(spacer);

            if (entry.State == ChatEntryState.Sent && !string.IsNullOrEmpty(entry.Id))
            {
                Button reply = new Button(() => BeginReply(entry)) { text = "Reply" };
                reply.AddToClassList("mini");
                head.Add(reply);
            }
            if (entry.State == ChatEntryState.Failed)
            {
                Button retry = new Button(() => Retry(entry)) { text = "Retry" };
                retry.AddToClassList("mini");
                retry.AddToClassList("danger");
                head.Add(retry);
            }

            if (!string.IsNullOrEmpty(entry.ReplyToId))
            {
                ChatEntry quoted = ChatStore.Instance.Find(entry.ReplyToId);
                Label quote = new Label(quoted != null
                    ? $"{quoted.SenderName}: {Shorten(quoted.Content, 70)}"
                    : "earlier message");
                quote.enableRichText = false;
                quote.AddToClassList("quote");
                texts.Add(quote);
            }
        }

        Label body = new Label(entry.Content);
        body.enableRichText = false;
        body.AddToClassList("body");
        texts.Add(body);

        if (entry.State != ChatEntryState.Sent)
        {
            Label state = new Label(entry.State == ChatEntryState.Pending ? "sending…" : "not sent");
            state.AddToClassList("state");
            state.EnableInClassList("failed", entry.State == ChatEntryState.Failed);
            texts.Add(state);
        }
    }

    private static string Shorten(string text, int max)
    {
        if (string.IsNullOrEmpty(text) || text.Length <= max) return text ?? "";
        return text.Substring(0, max - 1) + "…";
    }

    private static Color AvatarColor(string name)
    {
        int hash = 17;
        foreach (char character in name ?? "") hash = hash * 31 + character;
        float hue = ((hash & 0x7fffffff) % 360) / 360f;
        return Color.HSVToRGB(hue, 0.45f, 0.55f);
    }

    private bool IsAtBottom()
    {
        Scroller scroller = log.verticalScroller;
        return scroller.highValue <= 0f || scroller.value >= scroller.highValue - BottomThresholdPixels;
    }

    private void JumpToBottom()
    {
        followBottom = true;
        unseenWhileScrolledUp = 0;
        RefreshNewMessagesPill();
        log.schedule.Execute(() => log.verticalScroller.value = log.verticalScroller.highValue);
    }

    private void OnLogGeometryChanged(GeometryChangedEvent evt)
    {
        if (followBottom) log.verticalScroller.value = log.verticalScroller.highValue;
    }

    private void OnScrolled(float value)
    {
        followBottom = IsAtBottom();
        if (followBottom && unseenWhileScrolledUp > 0)
        {
            unseenWhileScrolledUp = 0;
            RefreshNewMessagesPill();
        }
    }

    private void RefreshNewMessagesPill()
    {
        newMessagesButton.style.display = unseenWhileScrolledUp > 0 ? DisplayStyle.Flex : DisplayStyle.None;
        newMessagesButton.text = unseenWhileScrolledUp == 1 ? "1 new message ↓" : $"{unseenWhileScrolledUp} new messages ↓";
    }

    private void BeginReply(ChatEntry entry)
    {
        if (entry == null || string.IsNullOrEmpty(entry.Id)) return;
        replyTo = entry;
        if (entry.Channel == "player" && !entry.IsSystem)
        {
            string other = entry.IsOwn ? entry.ScopeId : entry.SenderId;
            if (!string.IsNullOrEmpty(other) && other != whisperTargetId)
            {
                whisperTargetId = other;
                whisperTargetName = entry.IsOwn ? NameOfPlayer(other) : entry.SenderName;
                ChatStore.Instance.SetReadingChannel("player", whisperTargetId);
                RefreshTitle();
                RebuildRows();
                JumpToBottom();
                EnsureHistory("player");
            }
        }
        replyBar.style.display = DisplayStyle.Flex;
        replyText.text = $"Replying to {entry.SenderName}";
        input.Focus();
    }

    private void ClearReply()
    {
        replyTo = null;
        replyBar.style.display = DisplayStyle.None;
    }

    private void BeginWhisper(ChatEntry entry)
    {
        if (entry == null || entry.IsSystem || string.IsNullOrEmpty(entry.SenderId)) return;
        whisperTargetId = entry.SenderId;
        whisperTargetName = entry.SenderName;
        ShowChannel("player");
        input.Focus();
    }

    private void Retry(ChatEntry entry)
    {
        if (entry == null || entry.State != ChatEntryState.Failed) return;
        ChatStore.Instance.Remove(entry);
        input.value = entry.Content;
        input.Focus();
    }

    private void OnInputKeyDown(KeyDownEvent evt)
    {
        if (evt.keyCode != KeyCode.Return && evt.keyCode != KeyCode.KeypadEnter) return;
        evt.StopPropagation();
        Send();
    }

    private void Send()
    {
        string text = input.value?.Trim();
        if (string.IsNullOrEmpty(text)) return;

        if (ClientCommands.TryRun(text, out string localReply))
        {
            SetStatus(localReply);
            ResetInput();
            return;
        }

        ColyseusManager network = ColyseusManager.Instance;
        if (network == null || !network.IsConnected)
        {
            SetStatus("Not connected.");
            return;
        }

        if (text.StartsWith("/"))
        {
            network.SendDevCommand(text);
            ResetInput();
            return;
        }

        if (Time.unscaledTime - lastSentAt < sendCooldownSeconds)
        {
            SetStatus("Slow down a little.");
            return;
        }
        if (text.Length > maxLength) text = text.Substring(0, maxLength);

        string sentToId = null;
        string sentToAllianceId = null;
        if (activeChannel == "player")
        {
            if (string.IsNullOrEmpty(whisperTargetId))
            {
                SetStatus("Tap a player's name to whisper them.");
                return;
            }
            sentToId = whisperTargetId;
        }
        else if (activeChannel == "alliance")
        {
            sentToAllianceId = AllianceManager.Instance?.CurrentAlliance?.Id;
            if (string.IsNullOrEmpty(sentToAllianceId))
            {
                SetStatus("Join an alliance to use alliance chat.");
                return;
            }
        }

        string replyToId = replyTo?.Id;
        string clientRef = Guid.NewGuid().ToString("N");
        lastSentAt = Time.unscaledTime;
        network.SendChat(text, activeChannel, sentToId, sentToAllianceId, replyToId, clientRef);

        AuthManager auth = AuthManager.Instance;
        ChatStore.Instance.Add(new ChatEntry
        {
            ClientRef = clientRef,
            SenderId = auth?.PlayerId,
            SenderName = auth?.Username ?? "",
            SenderTag = auth?.AllianceTag,
            Channel = activeChannel,
            ScopeId = sentToId ?? sentToAllianceId,
            Content = text,
            ReplyToId = replyToId,
            CreatedAt = DateTime.UtcNow,
            IsOwn = true,
            State = ChatEntryState.Pending,
        });

        SetStatus(null);
        ClearReply();
        ResetInput();
    }

    private void ResetInput()
    {
        input.SetValueWithoutNotify(string.Empty);
        RefreshCounter();
        input.Focus();
    }

    private void RefreshCounter()
    {
        int length = input.value?.Length ?? 0;
        counter.text = $"{length}/{maxLength}";
        counter.style.display = length > maxLength * 0.8f ? DisplayStyle.Flex : DisplayStyle.None;
    }

    public void ShowError(string code, int retryAfterMs)
    {
        switch (code)
        {
            case "RATE_LIMITED":
                SetStatus(retryAfterMs > 0 ? $"Too fast, try again in {Mathf.CeilToInt(retryAfterMs / 1000f)}s." : "Too fast, try again shortly.");
                break;
            case "NOT_IN_ALLIANCE": SetStatus("You are not in that alliance."); break;
            case "ALLIANCE_REQUIRED": SetStatus("Pick an alliance channel first."); break;
            case "RECIPIENT_REQUIRED": SetStatus("Tap a player's name to whisper them."); break;
            case "INVALID_MESSAGE": SetStatus("That message can't be sent."); break;
            default: SetStatus("Message could not be sent."); break;
        }
    }

    private void SetStatus(string message)
    {
        status.text = message ?? "";
        status.style.display = string.IsNullOrEmpty(message) ? DisplayStyle.None : DisplayStyle.Flex;
    }
}
