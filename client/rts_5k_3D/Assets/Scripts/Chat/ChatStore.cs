using System;
using System.Collections.Generic;

public enum ChatEntryState { Sent, Pending, Failed }

public class ChatEntry
{
    public string Id;
    public string ClientRef;
    public string SenderId;
    public string SenderName;
    public string SenderTag;
    public string Channel;
    public string ScopeId;
    public string Content;
    public string ReplyToId;
    public DateTime CreatedAt;
    public bool IsSystem;
    public bool IsOwn;
    public ChatEntryState State = ChatEntryState.Sent;
}

public class ChatStore
{
    public const int MaxPerChannel = 300;

    private static ChatStore instance;
    public static ChatStore Instance => instance ??= new ChatStore();

    private readonly Dictionary<string, List<ChatEntry>> byChannel = new Dictionary<string, List<ChatEntry>>();
    private readonly Dictionary<string, ChatEntry> byId = new Dictionary<string, ChatEntry>();
    private readonly Dictionary<string, int> unread = new Dictionary<string, int>();
    private readonly HashSet<string> loadedHistory = new HashSet<string>();

    public event Action<ChatEntry> MessageAdded;
    public event Action<ChatEntry> MessageChanged;
    public event Action<string> ChannelReset;
    public event Action<string, int> UnreadChanged;

    public string ReadingChannel { get; private set; }
    public string ReadingScopeId { get; private set; }

    public IEnumerable<string> Channels => byChannel.Keys;

    public IReadOnlyList<ChatEntry> Messages(string channel)
        => byChannel.TryGetValue(channel, out List<ChatEntry> list) ? list : Array.Empty<ChatEntry>();

    public ChatEntry Find(string id)
        => !string.IsNullOrEmpty(id) && byId.TryGetValue(id, out ChatEntry entry) ? entry : null;

    public int Unread(string channel) => unread.TryGetValue(channel, out int count) ? count : 0;

    public bool HasLoadedHistory(string channel) => loadedHistory.Contains(channel);

    public void MarkHistoryLoaded(string channel) => loadedHistory.Add(channel);

    public void SetReadingChannel(string channel, string scopeId = null)
    {
        ReadingChannel = channel;
        ReadingScopeId = scopeId;
        if (channel != null) MarkRead(channel);
    }

    private bool IsBeingRead(ChatEntry entry)
    {
        if (entry.Channel != ReadingChannel) return false;
        if (entry.Channel != "player" || string.IsNullOrEmpty(ReadingScopeId)) return true;
        return entry.SenderId == ReadingScopeId || entry.ScopeId == ReadingScopeId;
    }

    public void MarkRead(string channel)
    {
        if (Unread(channel) == 0) return;
        unread[channel] = 0;
        UnreadChanged?.Invoke(channel, 0);
    }

    public bool Add(ChatEntry entry)
    {
        if (entry == null || string.IsNullOrEmpty(entry.Channel)) return false;
        if (!string.IsNullOrEmpty(entry.Id) && byId.ContainsKey(entry.Id)) return false;

        List<ChatEntry> list = ListFor(entry.Channel);
        int index = list.Count;
        while (index > 0 && list[index - 1].CreatedAt > entry.CreatedAt) index--;
        list.Insert(index, entry);
        if (!string.IsNullOrEmpty(entry.Id)) byId[entry.Id] = entry;

        while (list.Count > MaxPerChannel)
        {
            ChatEntry dropped = list[0];
            list.RemoveAt(0);
            if (!string.IsNullOrEmpty(dropped.Id)) byId.Remove(dropped.Id);
        }

        if (!entry.IsOwn && !entry.IsSystem && !IsBeingRead(entry))
        {
            int count = Unread(entry.Channel) + 1;
            unread[entry.Channel] = count;
            UnreadChanged?.Invoke(entry.Channel, count);
        }

        MessageAdded?.Invoke(entry);
        return true;
    }

    public void Confirm(string clientRef, string channel, string id)
    {
        ChatEntry pending = FindPending(clientRef, channel);
        if (pending == null) return;
        if (!string.IsNullOrEmpty(id) && byId.TryGetValue(id, out ChatEntry existing) && existing != pending)
        {
            Remove(pending);
            return;
        }
        pending.Id = id;
        pending.State = ChatEntryState.Sent;
        if (!string.IsNullOrEmpty(id)) byId[id] = pending;
        MessageChanged?.Invoke(pending);
    }

    public ChatEntry FailPending(string clientRef)
    {
        ChatEntry pending = FindPending(clientRef, null);
        if (pending == null) return null;
        pending.State = ChatEntryState.Failed;
        MessageChanged?.Invoke(pending);
        return pending;
    }

    private ChatEntry FindPending(string clientRef, string channel)
    {
        if (!string.IsNullOrEmpty(clientRef))
        {
            foreach (List<ChatEntry> list in byChannel.Values)
            {
                foreach (ChatEntry entry in list)
                {
                    if (entry.State == ChatEntryState.Pending && entry.ClientRef == clientRef) return entry;
                }
            }
            return null;
        }
        if (channel != null) return OldestPending(channel);
        ChatEntry oldest = null;
        foreach (string key in byChannel.Keys)
        {
            ChatEntry candidate = OldestPending(key);
            if (candidate != null && (oldest == null || candidate.CreatedAt < oldest.CreatedAt)) oldest = candidate;
        }
        return oldest;
    }

    public void Remove(ChatEntry entry)
    {
        if (entry == null) return;
        if (byChannel.TryGetValue(entry.Channel, out List<ChatEntry> list) && list.Remove(entry))
        {
            if (!string.IsNullOrEmpty(entry.Id)) byId.Remove(entry.Id);
            ChannelReset?.Invoke(entry.Channel);
        }
    }

    public void Clear()
    {
        byChannel.Clear();
        byId.Clear();
        unread.Clear();
        loadedHistory.Clear();
        ChannelReset?.Invoke(null);
    }

    private ChatEntry OldestPending(string channel)
    {
        List<ChatEntry> list = ListFor(channel);
        for (int index = 0; index < list.Count; index++)
        {
            if (list[index].IsOwn && list[index].State == ChatEntryState.Pending) return list[index];
        }
        return null;
    }

    public bool IsLast(ChatEntry entry)
    {
        List<ChatEntry> list = ListFor(entry.Channel);
        return list.Count > 0 && list[list.Count - 1] == entry;
    }

    private List<ChatEntry> ListFor(string channel)
    {
        if (!byChannel.TryGetValue(channel, out List<ChatEntry> list))
        {
            list = new List<ChatEntry>();
            byChannel[channel] = list;
        }
        return list;
    }

    public static ChatEntry FromMessage(ChatMessage msg, string ownPlayerId)
    {
        DateTime createdAt;
        if (!DateTime.TryParse(msg.createdAt, null, System.Globalization.DateTimeStyles.AdjustToUniversal, out createdAt))
            createdAt = DateTime.UtcNow;
        return new ChatEntry
        {
            Id = string.IsNullOrEmpty(msg.id) ? null : msg.id,
            SenderId = msg.senderId,
            SenderName = msg.senderUsername,
            SenderTag = msg.senderAllianceTag,
            Channel = msg.channel ?? "kingdom",
            ScopeId = msg.channel == "player" ? msg.sentToId : msg.sentToAllianceId,
            Content = msg.content,
            ReplyToId = msg.replyToId,
            CreatedAt = createdAt,
            IsSystem = msg.isSystemMessage,
            IsOwn = !msg.isSystemMessage && !string.IsNullOrEmpty(ownPlayerId) && msg.senderId == ownPlayerId,
        };
    }
}
