using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.Pool;
using TMPro;
using Cysharp.Threading.Tasks;

public class ChatManager : MonoBehaviour, ILoadable {
    public static ChatManager Instance { get; private set; }

    public enum RowKind { Simple, Extended }

    [Serializable]
    public class ChatView {
        [Tooltip("Channel this view renders: kingdom / alliance / group / player. " +
                 "Leave blank (or \"all\") to show every channel — e.g. a preview box.")]
        public string channel = "kingdom";
        [Tooltip("Which row prefab/pool to use: Simple (compact) or Extended (full).")]
        public RowKind rowKind = RowKind.Extended;
        [Tooltip("Scroll View > Viewport > Content transform that holds message rows.")]
        public RectTransform content;
        public ScrollRect scrollRect;
        [Tooltip("Trim oldest rows past this count. 0 = no cap. e.g. preview ~5, full ~100.")]
        public int maxMessages = 100;

        [NonSerialized] public Queue<ChatMessageDetail> active;

        public bool Accepts(string msgChannel) {
            if (string.IsNullOrEmpty(channel) ||
                channel.Equals("all", StringComparison.OrdinalIgnoreCase)) {
                return true;
            }
            return string.Equals(channel, msgChannel, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Header("Send")]
    [SerializeField] private TMP_InputField inputField;
    [Tooltip("Channel new messages are sent to. Changed at runtime by channel tabs.")]
    [SerializeField] private string activeChannel = "kingdom";
    [Tooltip("Seconds between messages on the same channel. Mirrors the server's bumper.")]
    [SerializeField] private float sendCooldownSeconds = 1f;

    [Header("System Messages")]
    [SerializeField] private string systemSenderName = "System";
    [SerializeField] private string systemAllianceTag = "[System]";

    private string activeScopeId;

    private readonly Dictionary<string, float> lastSentAt = new Dictionary<string, float>();

    [Header("Views")]
    [Tooltip("One entry per channel tab, plus any preview boxes. Each renders independently.")]
    [SerializeField] private List<ChatView> views = new List<ChatView>();

    [Header("Simple Rows")]
    [Tooltip("Compact row prefab (ChatMessageSimple) for preview boxes.")]
    [SerializeField] private ChatMessageSimple simpleItemPrefab;
    [SerializeField] private Transform simplePoolContainer;
    [SerializeField] private int simpleDefaultCapacity = 10;
    [SerializeField] private int simpleMaxPoolSize = 20;

    [Header("Extended Rows")]
    [Tooltip("Full row prefab (ExtendedChatMessage) for the expanded chat log.")]
    [SerializeField] private ExtendedChatMessage extendedItemPrefab;
    [SerializeField] private Transform extendedPoolContainer;
    [SerializeField] private int extendedDefaultCapacity = 110;
    [SerializeField] private int extendedMaxPoolSize = 150;

    private ObjectPool<ChatMessageDetail> simplePool;
    private ObjectPool<ChatMessageDetail> extendedPool;
    private bool initialized;

    public string ActiveChannel => activeChannel;

    private void Awake() {
        if (Instance != null && Instance != this) { Destroy(gameObject); return; }
        EnsureInitialized();
    }

    private void EnsureInitialized() {
        if (initialized) return;
        initialized = true;

        Instance = this;

        foreach (var view in views) view.active = new Queue<ChatMessageDetail>();

        simplePool = CreatePool(simpleItemPrefab, simplePoolContainer,
            simpleDefaultCapacity, simpleMaxPoolSize);
        extendedPool = CreatePool(extendedItemPrefab, extendedPoolContainer,
            extendedDefaultCapacity, extendedMaxPoolSize);
    }

    private ObjectPool<ChatMessageDetail> CreatePool(
        ChatMessageDetail prefab, Transform container, int capacity, int max) {
        if (prefab == null) return null;
        return new ObjectPool<ChatMessageDetail>(
            createFunc: () => Instantiate(prefab, container),
            actionOnGet: (item) => item.gameObject.SetActive(true),
            actionOnRelease: (item) => {
                item.gameObject.SetActive(false);
                item.transform.SetParent(container, false);
            },
            actionOnDestroy: (item) => Destroy(item.gameObject),
            collectionCheck: false,
            defaultCapacity: capacity,
            maxSize: max
        );
    }

    private ObjectPool<ChatMessageDetail> PoolFor(ChatView view) {
        return view.rowKind == RowKind.Simple ? simplePool : extendedPool;
    }

    public string LoadLabel => "Chat";
    public float LoadWeight => 2.5f;

    public async UniTask LoadAsync(IProgress<float> progress) {
        EnsureInitialized();

        await PrewarmPool(extendedPool, extendedDefaultCapacity,
            Cysharp.Threading.Tasks.Progress.Create<float>(f => progress?.Report(f * 0.5f)));
        await PrewarmPool(simplePool, simpleDefaultCapacity,
            Cysharp.Threading.Tasks.Progress.Create<float>(f => progress?.Report(0.5f + f * 0.5f)));
        progress?.Report(1f);
    }

    private async UniTask PrewarmPool(
        ObjectPool<ChatMessageDetail> pool, int count, IProgress<float> progress) {
        if (pool == null) { progress?.Report(1f); return; }

        var warmed = new List<ChatMessageDetail>(count);
        for (int i = 0; i < count; i++) {
            warmed.Add(pool.Get());
            if ((i & 7) == 0) {
                progress?.Report((float)i / count);
                await UniTask.Yield();
            }
        }
        foreach (ChatMessageDetail item in warmed) pool.Release(item);
        progress?.Report(1f);
    }

    private void OnEnable() {
        if (inputField != null) inputField.onSubmit.AddListener(OnInputSubmit);
        ChatStore.Instance.MessageAdded += RenderEntry;
        RebuildViews();
    }

    private void OnDisable() {
        if (inputField != null) inputField.onSubmit.RemoveListener(OnInputSubmit);
        ChatStore.Instance.MessageAdded -= RenderEntry;
    }

    private void OnDestroy() {
        if (Instance == this) Instance = null;
    }

    public void SetActiveChannel(string channel, string scopeId = null) {
        activeChannel = channel;
        activeScopeId = scopeId;
    }

    private void OnInputSubmit(string text) {
        SendCurrentMessage();
    }

    public void SendCurrentMessage() {
        if (inputField == null) return;

        string content = inputField.text?.Trim();
        if (string.IsNullOrEmpty(content)) return;

        if (ColyseusManager.Instance == null || !ColyseusManager.Instance.IsConnected) {
            Debug.LogWarning("[ChatManager] Not connected — message not sent.");
            return;
        }

        if (content.StartsWith("/")) {
            ColyseusManager.Instance.SendDevCommand(content);
            inputField.text = string.Empty;
            inputField.ActivateInputField();
            return;
        }

        if (lastSentAt.TryGetValue(activeChannel, out float last) &&
            Time.unscaledTime - last < sendCooldownSeconds) {
            ShowSystemMessage("Sending messages too fast, please wait...", activeChannel);
            return;
        }
        lastSentAt[activeChannel] = Time.unscaledTime;

        string sentToId = activeChannel == "player" ? activeScopeId : null;
        string sentToAllianceId = activeChannel == "alliance" ? activeScopeId : null;
        string clientRef = Guid.NewGuid().ToString("N");
        ColyseusManager.Instance.SendChat(content, activeChannel, sentToId, sentToAllianceId, null, clientRef);

        ShowOwnMessage(content, clientRef);

        inputField.text = string.Empty;
        inputField.ActivateInputField();
    }

    private void ShowOwnMessage(string content, string clientRef) {
        AuthManager auth = AuthManager.Instance;
        ChatStore.Instance.Add(new ChatEntry {
            ClientRef = clientRef,
            SenderId = auth?.PlayerId,
            SenderName = auth?.Username ?? string.Empty,
            SenderTag = auth?.AllianceTag,
            Channel = activeChannel,
            ScopeId = activeScopeId,
            Content = content,
            CreatedAt = DateTime.UtcNow,
            IsOwn = true,
            State = ChatEntryState.Pending,
        });
    }

    public void HandleChatError(ChatErrorMessage msg) {
        ChatWindow window = ChatWindow.Instance;
        if (window != null && window.IsOpen) {
            window.ShowError(msg.error, msg.retryAfterMs);
            return;
        }
        string text = msg.error == "RATE_LIMITED"
            ? "Sending messages too fast, please wait..."
            : "Message could not be sent.";
        ShowSystemMessage(text, activeChannel);
    }

    public void ShowSystemMessage(string text, string channel) {
        ChatStore.Instance.Add(new ChatEntry {
            SenderName = systemSenderName,
            Channel = channel,
            Content = text,
            CreatedAt = DateTime.UtcNow,
            IsSystem = true,
        });
    }

    private void RenderEntry(ChatEntry entry) {
        if (!ChatStore.Instance.IsLast(entry)) return;
        foreach (var view in views) {
            if (view.content != null && view.Accepts(entry.Channel)) AddToView(view, ToMessageData(entry));
        }
    }

    private void RebuildViews() {
        ChatStore store = ChatStore.Instance;
        foreach (var view in views) {
            if (view.content == null || view.active == null) continue;
            ObjectPool<ChatMessageDetail> pool = PoolFor(view);
            if (pool == null) continue;
            while (view.active.Count > 0) pool.Release(view.active.Dequeue());

            List<ChatEntry> entries = new List<ChatEntry>();
            foreach (string channel in store.Channels) {
                if (view.Accepts(channel)) entries.AddRange(store.Messages(channel));
            }
            entries.Sort((left, right) => left.CreatedAt.CompareTo(right.CreatedAt));
            int start = view.maxMessages > 0 ? Mathf.Max(0, entries.Count - view.maxMessages) : 0;
            for (int index = start; index < entries.Count; index++) AddToView(view, ToMessageData(entries[index]));
        }
    }

    private MessageData ToMessageData(ChatEntry entry) {
        return new MessageData {
            message = entry.Content,
            senderName = entry.IsSystem ? systemSenderName : entry.SenderName,
            senderAllianceTag = entry.IsSystem
                ? systemAllianceTag
                : FormatAllianceTag(entry.SenderTag),
            timestamp = entry.CreatedAt,
            isSystem = entry.IsSystem,
            isRtl = IsRightToLeft(entry.Content),
        };
    }

    private static string FormatAllianceTag(string tag) {
        return string.IsNullOrEmpty(tag) ? string.Empty : $"[{tag}]";
    }

    private static bool IsRightToLeft(string text) {
        if (string.IsNullOrEmpty(text)) return false;
        foreach (char c in text) {
            if ((c >= 0x0590 && c <= 0x05FF) ||
                (c >= 0x0600 && c <= 0x06FF) ||
                (c >= 0x0750 && c <= 0x077F) ||
                (c >= 0xFB50 && c <= 0xFDFF) ||
                (c >= 0xFE70 && c <= 0xFEFF)) {
                return true;
            }
        }
        return false;
    }

    private void AddToView(ChatView view, MessageData data) {
        ObjectPool<ChatMessageDetail> pool = PoolFor(view);
        if (pool == null) {
            Debug.LogWarning($"[ChatManager] No {view.rowKind} prefab assigned — row skipped.");
            return;
        }

        ChatMessageDetail item = pool.Get();
        item.transform.SetParent(view.content, false);
        item.transform.SetAsLastSibling();
        item.Init(data);
        view.active.Enqueue(item);

        if (view.maxMessages > 0) {
            while (view.active.Count > view.maxMessages) {
                pool.Release(view.active.Dequeue());
            }
        }

        item.RebuildLayout();
        if (view.content != null) {
            LayoutRebuilder.ForceRebuildLayoutImmediate(view.content);
        }

        ScrollToBottom(view.scrollRect);
    }

    private void ScrollToBottom(ScrollRect scrollRect) {
        if (scrollRect == null) return;
        Canvas.ForceUpdateCanvases();
        scrollRect.verticalNormalizedPosition = 0f;
    }
}
