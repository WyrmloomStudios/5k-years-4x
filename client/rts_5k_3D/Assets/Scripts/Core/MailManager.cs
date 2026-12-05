using UnityEngine;
using System;
using System.Collections.Generic;
using System.Threading;
using Cysharp.Threading.Tasks;
using UnityEngine.Pool;
using Game.Mail;

public class MailManager : MonoBehaviour, ILoadable
{
    public static MailManager instance;

    [Header("Prefabs")]
    [SerializeField] private MailAttachmentButton mailAttachmentButtonPrefab;

    [Header("Pool")]
    [SerializeField] private Transform poolContainer;
    [SerializeField] private int defaultCapacity = 10;
    [SerializeField] private int maxPoolSize = 20;

    private readonly MailStore<MailDto> store = new MailStore<MailDto>(FavoriteFilter);

    public List<MailDto> Mail => store.Items;
    public int UnreadCount => store.UnreadCount;
    public string CategoryFilter => store.CategoryFilter;

    private readonly Dictionary<string, MailCursorDto> cursorByFilter = new Dictionary<string, MailCursorDto>();
    private readonly HashSet<string> loadingFilters = new HashSet<string>();

    public bool HasMore => cursorByFilter.TryGetValue(FilterKey(CategoryFilter), out MailCursorDto cursor) && cursor != null;

    private static string FilterKey(string filter) => filter ?? "";

    public Action<List<MailDto>> OnMailLoaded;
    public Action<MailDto> OnMailReceived;
    public Action<string> OnMailRemoved;
    public Action<int> OnUnreadCountChanged;
    public Action<MailClaimResponse> OnMailClaimed;
    public Action<MailAttachmentClaimResponse> OnAttachmentClaimed;
    public Action<MailDto> OnMailUpdated;

    public ObjectPool<MailAttachmentButton> mailAttachmentButtonPool;

    private const int PageSize = 20;
    public const string FavoriteFilter = "favorite";
    public string LoadLabel => "Mail";
    public float LoadWeight => 1.5f;

    private bool initialized;

    private const float DeleteFlushDelaySeconds = 1.5f;
    private CancellationTokenSource deleteFlushCts;

    private const float ReadFlushDelaySeconds = 1.5f;
    private CancellationTokenSource readFlushCts;

    private void Awake()
    {
        if (instance != null && instance != this)
        {
            Destroy(gameObject);
            return;
        }
        instance = this;
        EnsureInitialized();
    }

    private void EnsureInitialized()
    {
        if (initialized) return;
        initialized = true;

        mailAttachmentButtonPool = new ObjectPool<MailAttachmentButton>(
            createFunc: () => Instantiate(mailAttachmentButtonPrefab, poolContainer),
            actionOnGet: (button) => button.gameObject.SetActive(true),
            actionOnRelease: (button) => button.gameObject.SetActive(false),
            actionOnDestroy: (button) => Destroy(button.gameObject),
            collectionCheck: false,
            defaultCapacity: defaultCapacity,
            maxSize: maxPoolSize
        );
    }

    public async UniTask LoadAsync(IProgress<float> progress)
    {
        await UniTask.WaitUntil(() => ApiClient.Instance != null);
        await FetchUnreadCount();
        await FetchMail();
        progress?.Report(1f);
    }

    public async UniTask FetchMail(string category = null)
    {
        string filter = string.IsNullOrEmpty(category) ? null : category;
        if (store.Select(filter))
        {
            OnMailLoaded?.Invoke(Mail);
            await FetchNewer(filter);
            return;
        }
        await ReloadFilter(filter);
    }

    private async UniTask ReloadFilter(string filter)
    {
        await FlushPending();
        store.ResetView(filter);
        cursorByFilter.Remove(FilterKey(filter));
        await LoadPage(filter, reset: true);
    }

    public async UniTaskVoid LoadMore()
    {
        if (!HasMore) return;
        await LoadPage(CategoryFilter, reset: false);
    }

    private static string ListEndpoint(string filter)
    {
        string endpoint = $"/mail?limit={PageSize}";
        if (filter == FavoriteFilter)
            endpoint += "&favorite=true";
        else if (!string.IsNullOrEmpty(filter))
            endpoint += $"&category={filter}";
        return endpoint;
    }

    private async UniTask LoadPage(string filter, bool reset)
    {
        string key = FilterKey(filter);
        if (!loadingFilters.Add(key)) return;
        try
        {
            string endpoint = ListEndpoint(filter);
            if (!reset && cursorByFilter.TryGetValue(key, out MailCursorDto cursor) && cursor != null)
                endpoint += $"&before={Uri.EscapeDataString(cursor.Before)}&beforeId={cursor.BeforeId}";

            MailListResponse res = await ApiClient.Instance.Get<MailListResponse>(endpoint);
            store.AppendPage(filter, res?.Mail);
            cursorByFilter[key] = res?.NextCursor;

            if (filter == CategoryFilter) OnMailLoaded?.Invoke(Mail);
            if (reset)
            {
                await FlushPending();
                await FetchUnreadCount();
            }
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] LoadPage failed: {e}");
        }
        finally
        {
            loadingFilters.Remove(key);
        }
    }

    private async UniTask FetchNewer(string filter)
    {
        DateTime? syncedThrough = store.SyncedThrough(filter);
        if (!syncedThrough.HasValue)
        {
            await ReloadFilter(filter);
            return;
        }

        string key = FilterKey(filter);
        if (!loadingFilters.Add(key)) return;
        bool gap = false;
        try
        {
            string after = syncedThrough.Value.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", System.Globalization.CultureInfo.InvariantCulture);
            MailListResponse res = await ApiClient.Instance.Get<MailListResponse>($"{ListEndpoint(filter)}&after={Uri.EscapeDataString(after)}");
            gap = res?.NextCursor != null;
            if (!gap && store.InsertNewer(filter, res?.Mail) > 0)
            {
                if (filter == CategoryFilter) OnMailLoaded?.Invoke(Mail);
                await FlushPending();
                await FetchUnreadCount();
            }
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] FetchNewer failed: {e}");
        }
        finally
        {
            loadingFilters.Remove(key);
        }

        if (gap) await ReloadFilter(filter);
    }

    public async UniTask FetchUnreadCount()
    {
        try
        {
            var res = await ApiClient.Instance.Get<MailUnreadCountResponse>("/mail/unread-count");
            store.SetUnreadCount(res?.Count ?? 0);
            OnUnreadCountChanged?.Invoke(UnreadCount);
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] FetchUnreadCount failed: {e}");
        }
    }

    public async UniTask<MailDetailDto> OpenMail(string mailId)
    {
        try
        {
            var res = await ApiClient.Instance.Get<MailDetailResponse>($"/mail/{mailId}");
            if (store.MarkReadLocal(mailId)) OnUnreadCountChanged?.Invoke(UnreadCount);
            return res?.Mail;
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] OpenMail failed: {e}");
            return null;
        }
    }

    public void MarkRead(params string[] mailIds)
    {
        if (mailIds == null || mailIds.Length == 0) return;

        var queued = store.QueueRead(mailIds);
        if (queued.Count == 0) return;

        OnUnreadCountChanged?.Invoke(UnreadCount);
        ScheduleReadFlush();
    }

    private void ScheduleReadFlush()
    {
        readFlushCts?.Cancel();
        readFlushCts?.Dispose();
        readFlushCts = new CancellationTokenSource();
        ReadFlushAfterDelay(readFlushCts.Token).Forget();
    }

    private async UniTaskVoid ReadFlushAfterDelay(CancellationToken token)
    {
        try
        {
            await UniTask.Delay(TimeSpan.FromSeconds(ReadFlushDelaySeconds), cancellationToken: token);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        await FlushReads();
    }

    public async UniTask FlushReads()
    {
        readFlushCts?.Cancel();
        if (store.PendingReadCount == 0) return;

        var ids = store.TakePendingReads();

        try
        {
            await ApiClient.Instance.Post("/mail/read", new { mailIds = ids });
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] FlushReads failed for {ids.Length} mail, retrying: {e}");
            store.RequeueReads(ids);
            ScheduleReadFlush();
        }
    }

    public async UniTask<MailClaimResponse> Claim(string mailId)
    {
        try
        {
            var res = await ApiClient.Instance.Post<MailClaimResponse>($"/mail/{mailId}/claim", new { });
            var entry = store.MarkClaimedLocal(mailId);
            if (entry != null)
            {
                OnUnreadCountChanged?.Invoke(UnreadCount);
                OnMailUpdated?.Invoke(entry);
            }
            OnMailClaimed?.Invoke(res);
            return res;
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] Claim failed: {e}");
            return null;
        }
    }

    public async UniTask<MailAttachmentClaimResponse> ClaimAttachment(string attachmentId)
    {
        try
        {
            var res = await ApiClient.Instance.Post<MailAttachmentClaimResponse>(
                $"/mail/attachments/{attachmentId}/claim", new { });
            if (res != null)
            {
                if (res.MailFullyClaimed)
                {
                    var entry = store.MarkClaimedLocal(res.MailId);
                    if (entry != null)
                    {
                        OnUnreadCountChanged?.Invoke(UnreadCount);
                        OnMailUpdated?.Invoke(entry);
                    }
                }
                OnAttachmentClaimed?.Invoke(res);
            }
            return res;
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] ClaimAttachment failed: {e}");
            return null;
        }
    }

    public async UniTaskVoid ClaimAll(string category = null)
    {
        try
        {
            object body = string.IsNullOrEmpty(category) ? new { } : new { category };
            var res = await ApiClient.Instance.Post<MailClaimAllResponse>("/mail/claim-all", body);
            if (res?.Claimed == null) return;

            foreach (var claim in res.Claimed)
            {
                var entry = store.MarkClaimedLocal(claim.MailId);
                if (entry != null)
                {
                    OnUnreadCountChanged?.Invoke(UnreadCount);
                    OnMailUpdated?.Invoke(entry);
                }
                OnMailClaimed?.Invoke(claim);
            }
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] ClaimAll failed: {e}");
        }
    }

    public void DeleteMail(params string[] mailIds)
    {
        if (mailIds == null || mailIds.Length == 0) return;

        var removed = store.QueueDelete(mailIds);
        if (removed.Count == 0) return;

        OnUnreadCountChanged?.Invoke(UnreadCount);
        foreach (var id in removed) OnMailRemoved?.Invoke(id);
        ScheduleFlush();
    }

    private void ScheduleFlush()
    {
        deleteFlushCts?.Cancel();
        deleteFlushCts?.Dispose();
        deleteFlushCts = new CancellationTokenSource();
        FlushAfterDelay(deleteFlushCts.Token).Forget();
    }

    private async UniTaskVoid FlushAfterDelay(CancellationToken token)
    {
        try
        {
            await UniTask.Delay(TimeSpan.FromSeconds(DeleteFlushDelaySeconds), cancellationToken: token);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        await FlushDeletes();
    }

    public async UniTask FlushDeletes()
    {
        deleteFlushCts?.Cancel();
        if (store.PendingDeleteCount == 0) return;

        var ids = store.TakePendingDeletes();

        try
        {
            if (ids.Length == 1)
                await ApiClient.Instance.Delete<MailDeleteResponse>($"/mail/{ids[0]}");
            else
                await ApiClient.Instance.Delete<MailDeleteResponse>("/mail", new { mailIds = ids });

            store.ConfirmDeletes(ids);
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] FlushDeletes failed, restoring {ids.Length} mail: {e}");
            store.RestoreRemoved(ids);
            OnUnreadCountChanged?.Invoke(UnreadCount);
            OnMailLoaded?.Invoke(Mail);
        }
    }

    public async UniTask SetFavorite(string mailId, bool isFavorite)
    {
        var change = store.SetFavoriteLocal(mailId, isFavorite);
        if (change.Found) OnMailUpdated?.Invoke(change.Entry);

        try
        {
            await ApiClient.Instance.Post($"/mail/{mailId}/favorite", new { isFavorite });
            store.ConfirmFavorite(mailId);
        }
        catch (Exception e)
        {
            Debug.LogError($"[MailManager] SetFavorite failed: {e}");
            if (change.Found)
            {
                var entry = store.RevertFavorite(mailId, change.Previous);
                if (entry != null) OnMailUpdated?.Invoke(entry);
            }
        }
    }

    public void ReceiveMail(MailDto mail)
    {
        if (mail == null) return;

        bool inserted = store.ReceiveMail(mail);
        OnUnreadCountChanged?.Invoke(UnreadCount);
        if (inserted) OnMailReceived?.Invoke(mail);
    }

    public async UniTask FlushPending()
    {
        await FlushReads();
        await FlushDeletes();
    }

    private void OnApplicationPause(bool pause)
    {
        if (pause) FlushPending().Forget();
    }

    private void OnApplicationQuit()
    {
        FlushPending().Forget();
    }
}
