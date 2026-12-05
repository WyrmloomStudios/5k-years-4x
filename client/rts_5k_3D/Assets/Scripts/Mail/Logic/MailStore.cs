using System;
using System.Collections.Generic;

namespace Game.Mail
{
    public interface IMailItem : IMailDeletable
    {
        string Id { get; }
        string Category { get; }
        DateTime CreatedAt { get; }
        bool IsRead { get; set; }
        new bool IsClaimed { get; set; }
        new bool IsFavorite { get; set; }
        new bool HasAttachments { get; set; }
    }

    public sealed class MailStore<T> where T : class, IMailItem
    {
        private const string AllKey = "";

        private readonly string favoriteKey;
        private readonly Dictionary<string, View> views = new Dictionary<string, View>();
        private readonly Dictionary<string, T> byId = new Dictionary<string, T>();
        private readonly HashSet<string> pendingReads = new HashSet<string>();
        private readonly HashSet<string> pendingDeletes = new HashSet<string>();
        private readonly Dictionary<string, Removed> removedCache =
            new Dictionary<string, Removed>();
        private readonly HashSet<string> confirmedDeletes = new HashSet<string>();
        private readonly Dictionary<string, bool> pendingFavorites = new Dictionary<string, bool>();

        public MailStore(string favoriteFilter = "favorite")
        {
            favoriteKey = favoriteFilter;
            views[AllKey] = new View();
        }

        public List<T> Items => CurrentView.Items;
        public int UnreadCount { get; private set; }
        public string CategoryFilter { get; private set; }
        public bool IsLoaded => CurrentView.Loaded;
        public int PendingReadCount => pendingReads.Count;
        public int PendingDeleteCount => pendingDeletes.Count;

        private View CurrentView => ViewFor(CategoryFilter);

        private sealed class View
        {
            public readonly List<T> Items = new List<T>();
            public bool Loaded;
            public DateTime? SyncedThrough;
        }

        private struct Removed
        {
            public T Dto;
            public HashSet<string> ViewKeys;
            public bool WasUnread;
        }

        public readonly struct FavoriteChange
        {
            public readonly bool Found;
            public readonly bool Previous;
            public readonly T Entry;

            public FavoriteChange(bool found, bool previous, T entry)
            {
                Found = found;
                Previous = previous;
                Entry = entry;
            }
        }

        private static string KeyOf(string filter) => string.IsNullOrEmpty(filter) ? AllKey : filter;

        private View ViewFor(string filter)
        {
            string key = KeyOf(filter);
            if (!views.TryGetValue(key, out View view))
            {
                view = new View();
                views[key] = view;
            }
            return view;
        }

        public bool Select(string filter)
        {
            CategoryFilter = string.IsNullOrEmpty(filter) ? null : filter;
            return CurrentView.Loaded;
        }

        public void Reset(string filter)
        {
            Select(filter);
            ResetView(filter);
        }

        public void ResetView(string filter)
        {
            View view = ViewFor(filter);
            view.Items.Clear();
            view.Loaded = false;
            view.SyncedThrough = null;
        }

        public List<T> ItemsFor(string filter) =>
            views.TryGetValue(KeyOf(filter), out View view) ? view.Items : null;

        public DateTime? SyncedThrough(string filter) =>
            views.TryGetValue(KeyOf(filter), out View view) ? view.SyncedThrough : null;

        public void AppendPage(IEnumerable<T> page) => AppendPage(CategoryFilter, page);

        public void AppendPage(string filter, IEnumerable<T> page)
        {
            View view = ViewFor(filter);
            view.Loaded = true;
            if (page != null)
            {
                foreach (T incoming in page)
                {
                    T entry = Merge(incoming);
                    if (entry == null) continue;
                    Advance(view, entry.CreatedAt);
                    if (BelongsIn(KeyOf(filter), entry)) InsertSorted(view, entry);
                }
            }
            if (KeyOf(filter) == favoriteKey) ApplyPendingFavorites(view);
        }

        public int InsertNewer(string filter, IEnumerable<T> newestFirst)
        {
            if (newestFirst == null) return 0;
            View view = ViewFor(filter);
            int inserted = 0;
            foreach (T incoming in newestFirst)
            {
                T entry = Merge(incoming);
                if (entry == null) continue;
                Advance(view, entry.CreatedAt);
                if (BelongsIn(KeyOf(filter), entry) && InsertSorted(view, entry)) inserted++;
            }
            return inserted;
        }

        private bool BelongsIn(string key, T entry) =>
            key != favoriteKey || !pendingFavorites.TryGetValue(entry.Id, out bool favorite) || favorite;

        private void ApplyPendingFavorites(View favorites)
        {
            foreach (var pending in pendingFavorites)
            {
                if (!pending.Value || !byId.TryGetValue(pending.Key, out T entry)) continue;
                InsertSorted(favorites, entry);
            }
        }

        private T Merge(T incoming)
        {
            if (incoming == null || string.IsNullOrEmpty(incoming.Id) || IsDeleted(incoming.Id)) return null;
            if (byId.TryGetValue(incoming.Id, out T existing)) return existing;
            byId[incoming.Id] = incoming;
            return incoming;
        }

        private bool IsDeleted(string id) =>
            pendingDeletes.Contains(id) || removedCache.ContainsKey(id) || confirmedDeletes.Contains(id);

        private static void Advance(View view, DateTime createdAt)
        {
            if (!view.SyncedThrough.HasValue || createdAt > view.SyncedThrough.Value)
                view.SyncedThrough = createdAt;
        }

        private static bool InsertSorted(View view, T entry)
        {
            List<T> items = view.Items;
            for (int index = 0; index < items.Count; index++)
                if (items[index].Id == entry.Id) return false;
            int position = 0;
            while (position < items.Count && items[position].CreatedAt >= entry.CreatedAt) position++;
            items.Insert(position, entry);
            return true;
        }

        public int SetUnreadCount(int count)
        {
            UnreadCount = count < 0 ? 0 : count;
            return UnreadCount;
        }

        public int AdjustUnread(int delta)
        {
            UnreadCount = Math.Max(0, UnreadCount + delta);
            return UnreadCount;
        }

        public bool MarkReadLocal(string id)
        {
            var entry = Find(id);
            if (entry == null || entry.IsRead) return false;
            entry.IsRead = true;
            AdjustUnread(-1);
            return true;
        }

        public List<string> QueueRead(IEnumerable<string> ids)
        {
            var queued = new List<string>();
            if (ids == null) return queued;
            foreach (var id in ids)
            {
                if (string.IsNullOrEmpty(id) || pendingReads.Contains(id)) continue;
                var entry = Find(id);
                if (entry == null || entry.IsRead) continue;
                entry.IsRead = true;
                AdjustUnread(-1);
                pendingReads.Add(id);
                queued.Add(id);
            }
            return queued;
        }

        public string[] TakePendingReads()
        {
            var arr = new string[pendingReads.Count];
            pendingReads.CopyTo(arr);
            pendingReads.Clear();
            return arr;
        }

        public void RequeueReads(IEnumerable<string> ids)
        {
            if (ids == null) return;
            foreach (var id in ids)
                if (!string.IsNullOrEmpty(id) && byId.ContainsKey(id)) pendingReads.Add(id);
        }

        public List<string> QueueDelete(IEnumerable<string> ids)
        {
            var removed = new List<string>();
            if (ids == null) return removed;
            foreach (var id in ids)
            {
                if (string.IsNullOrEmpty(id) || IsDeleted(id)) continue;
                var entry = Find(id);
                if (entry == null || !MailDeleteRules.CanDelete(entry)) continue;

                var viewKeys = new HashSet<string>();
                foreach (var pair in views)
                    if (pair.Value.Items.RemoveAll(item => item.Id == id) > 0) viewKeys.Add(pair.Key);

                byId.Remove(id);
                removedCache[id] = new Removed
                {
                    Dto = entry,
                    ViewKeys = viewKeys,
                    WasUnread = !entry.IsRead,
                };
                pendingDeletes.Add(id);
                pendingReads.Remove(id);
                if (!entry.IsRead) AdjustUnread(-1);
                removed.Add(id);
            }
            return removed;
        }

        public string[] TakePendingDeletes()
        {
            var arr = new string[pendingDeletes.Count];
            pendingDeletes.CopyTo(arr);
            pendingDeletes.Clear();
            return arr;
        }

        public void ConfirmDeletes(IEnumerable<string> ids)
        {
            if (ids == null) return;
            foreach (var id in ids)
            {
                removedCache.Remove(id);
                confirmedDeletes.Add(id);
            }
        }

        public void RestoreRemoved(IEnumerable<string> ids)
        {
            if (ids == null) return;

            var toRestore = new List<Removed>();
            foreach (var id in ids)
            {
                if (!removedCache.TryGetValue(id, out var removed)) continue;
                removedCache.Remove(id);
                pendingDeletes.Remove(id);
                toRestore.Add(removed);
            }

            foreach (var removed in toRestore)
                foreach (string key in removed.ViewKeys)
                    if (views.TryGetValue(key, out View view)) InsertSorted(view, removed.Dto);

            foreach (var removed in toRestore)
            {
                byId[removed.Dto.Id] = removed.Dto;
                if (removed.WasUnread) AdjustUnread(1);
            }
        }

        public T MarkClaimedLocal(string id)
        {
            var entry = Find(id);
            if (entry == null) return null;
            entry.IsClaimed = true;
            entry.HasAttachments = false;
            if (!entry.IsRead)
            {
                entry.IsRead = true;
                AdjustUnread(-1);
            }
            return entry;
        }

        public bool ReceiveMail(T mail)
        {
            if (mail == null || string.IsNullOrEmpty(mail.Id)) return false;
            if (byId.ContainsKey(mail.Id) || IsDeleted(mail.Id)) return false;
            if (!mail.IsRead) AdjustUnread(1);
            byId[mail.Id] = mail;

            bool insertedIntoCurrent = false;
            string currentKey = KeyOf(CategoryFilter);
            foreach (var pair in views)
            {
                if (pair.Key != AllKey && pair.Key != mail.Category) continue;
                InsertSorted(pair.Value, mail);
                if (pair.Key == currentKey) insertedIntoCurrent = true;
            }
            return insertedIntoCurrent;
        }

        public FavoriteChange SetFavoriteLocal(string id, bool value)
        {
            var entry = Find(id);
            if (entry == null) return new FavoriteChange(false, false, null);
            bool prev = entry.IsFavorite;
            pendingFavorites[id] = value;
            ApplyFavorite(entry, value);
            return new FavoriteChange(true, prev, entry);
        }

        public void ConfirmFavorite(string id)
        {
            if (!pendingFavorites.TryGetValue(id, out bool value)) return;
            pendingFavorites.Remove(id);
            var entry = Find(id);
            if (entry != null) ApplyFavorite(entry, value);
        }

        public T RevertFavorite(string id, bool prev)
        {
            pendingFavorites.Remove(id);
            var entry = Find(id);
            if (entry == null) return null;
            ApplyFavorite(entry, prev);
            return entry;
        }

        private void ApplyFavorite(T entry, bool value)
        {
            entry.IsFavorite = value;
            if (!views.TryGetValue(favoriteKey, out View favorites)) return;
            if (value) InsertSorted(favorites, entry);
            else favorites.Items.RemoveAll(item => item.Id == entry.Id);
        }

        private T Find(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            return byId.TryGetValue(id, out T entry) ? entry : null;
        }

    }
}
