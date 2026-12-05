using UnityEngine;
using System;
using System.Collections.Generic;
using Cysharp.Threading.Tasks;

public class Inventory : MonoBehaviour, ILoadable
{
    public static Inventory Instance { get; private set; }

    public static event Action OnInventoryChanged;

    private const int MaxReloadAttempts = 3;

    private readonly List<InventoryItem> items = new List<InventoryItem>();
    private bool initialized;
    private int mutationVersion;

    public IReadOnlyList<InventoryItem> Items => items;
    public string LoadLabel => "Inventory";
    public float LoadWeight => 2f;

    private void Awake()
    {
        EnsureInitialized();
    }

    private void Start()
    {
        gameObject.SetActive(false);
    }

    private void EnsureInitialized()
    {
        if (initialized) return;
        initialized = true;
        Instance = this;
    }

    public async UniTask LoadAsync(IProgress<float> progress)
    {
        EnsureInitialized();
        await LoadInventoryAsync();
        progress?.Report(1f);
    }

    public void RefreshInventory()
    {
        LoadInventoryAsync().Forget();
    }

    private async UniTask LoadInventoryAsync()
    {
        for (int attempt = 0; attempt < MaxReloadAttempts; attempt++)
        {
            int versionAtRequest = mutationVersion;
            InventoryResponse response;
            try
            {
                response = await ApiClient.Instance.Get<InventoryResponse>("/inventory");
            }
            catch (Exception e)
            {
                Debug.LogError($"[Inventory] Failed to load inventory: {e.Message}\n{e}");
                return;
            }
            if (response?.Inventory == null) return;
            if (versionAtRequest != mutationVersion) continue;

            items.Clear();
            items.AddRange(Array.ConvertAll(response.Inventory, InventoryItem.FromDto));
            OnInventoryChanged?.Invoke();
            return;
        }
    }

    public InventoryItem Find(string itemId)
    {
        foreach (InventoryItem item in items)
            if (item.GetItemId() == itemId) return item;
        return null;
    }

    public bool AddItemLocal(InventoryItem item)
    {
        if (item == null) return false;

        mutationVersion++;
        InventoryItem existing = Find(item.GetItemId());
        bool provisional = existing == null;
        if (provisional) items.Add(item.Clone());
        else existing.AddQuantity(item.GetQuantity());
        OnInventoryChanged?.Invoke();
        return provisional;
    }

    public void RemoveItemLocal(InventoryItem item)
    {
        if (item == null) return;

        InventoryItem existing = Find(item.GetItemId());
        if (existing == null) return;

        mutationVersion++;
        existing.AddQuantity(-item.GetQuantity());
        if (existing.GetQuantity() <= 0) items.Remove(existing);
        OnInventoryChanged?.Invoke();
    }

    public async UniTask<UseItemResultDto> UseItem(InventoryItem item, int quantity, string trainingQueueId = null, string commanderId = null)
    {
        if (item == null || quantity <= 0) return null;

        UseItemRequest request = new UseItemRequest
        {
            ItemId = item.GetItemId(),
            Quantity = quantity,
            IdempotencyKey = Guid.NewGuid().ToString(),
            TrainingQueueId = trainingQueueId,
            CommanderId = commanderId,
        };

        try
        {
            UseItemResultDto result = await ApiClient.Instance.Post<UseItemResultDto>("/inventory/use", request);
            if (result == null) return null;

            mutationVersion++;
            InventoryItem held = Find(item.GetItemId());
            if (held != null)
            {
                held.SetQuantity(result.Remaining);
                if (result.Remaining <= 0) items.Remove(held);
            }
            OnInventoryChanged?.Invoke();
            return result;
        }
        catch (Exception e)
        {
            Debug.LogError($"[Inventory] Use {item.GetName()} x{quantity} failed: {e.Message}");
            return null;
        }
    }
}
