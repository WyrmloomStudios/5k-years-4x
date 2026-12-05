using UnityEngine;
using System.Collections.Generic;
using System.Linq;
using Cysharp.Threading.Tasks;
using System;

public class CommanderManager : MonoBehaviour, ILoadable
{
    public static CommanderManager Instance { get; private set; }

    public List<Commander> Commanders { get; private set; } = new List<Commander>();
    public List<KingdomCommander> KingdomCommanders { get; private set; } = new List<KingdomCommander>();

    public CommanderConfigResponse Config { get; private set; }

    public Action<List<Commander>> OnCommandersLoaded;
    public Action<List<KingdomCommander>> OnKingdomCommandersLoaded;
    public Action<KingdomCommander> OnCommanderUnlocked;
    public Action<KingdomCommander> OnCommanderUpdated;
    public Action<CommanderConfigResponse> OnConfigLoaded;
    public Action<KingdomCommander, CommanderProgressMessage> OnCommanderProgress;

    private void Awake()
    {
        if (Instance == null)
        {
            Instance = this;
        }
        else
        {
            Destroy(gameObject);
            return;
        }
    }

    public string LoadLabel => "Commanders";
    public float LoadWeight => 1.5f;

    public async UniTask LoadAsync(IProgress<float> progress)
    {
        await UniTask.WaitUntil(() => ApiClient.Instance != null);
        await FetchCommanders();
        progress?.Report(1f);
    }

    public async UniTask FetchCommanders()
    {
        try
        {
            Debug.Log("[CommanderManager] Fetching /commanders, /commanders/kingdom and /commanders/config...");
            var allTask = ApiClient.Instance.Get<CommanderResponse>("/commanders");
            var kingdomTask = ApiClient.Instance.Get<KingdomCommanderResponse>("/commanders/kingdom");
            var configTask = ApiClient.Instance.Get<CommanderConfigResponse>("/commanders/config");

            var all = await allTask;
            Debug.Log($"[CommanderManager] /commanders response: all={(all == null ? "null" : "ok")}, Commanders={(all?.Commanders == null ? "null" : all.Commanders.Length.ToString())}");

            var kingdom = await kingdomTask;
            Debug.Log($"[CommanderManager] /commanders/kingdom response: kingdom={(kingdom == null ? "null" : "ok")}, Commanders={(kingdom?.Commanders == null ? "null" : kingdom.Commanders.Length.ToString())}");

            Config = await configTask;
            Debug.Log($"[CommanderManager] /commanders/config response: maxStars={Config?.MaxStars}, piecesPerStar={Config?.PiecesPerStar}, maxLevel={Config?.MaxLevel}");

            Commanders = all?.Commanders?.ToList() ?? new List<Commander>();
            KingdomCommanders = kingdom?.Commanders?.ToList() ?? new List<KingdomCommander>();
            Debug.Log($"[CommanderManager] Loaded {Commanders.Count} commanders, {KingdomCommanders.Count} kingdom commanders.");

            try
            {
                OnConfigLoaded?.Invoke(Config);
            }
            catch (System.Exception subEx)
            {
                Debug.LogError($"[CommanderManager] OnConfigLoaded subscriber threw: {subEx}");
            }

            try
            {
                OnCommandersLoaded?.Invoke(Commanders);
            }
            catch (System.Exception subEx)
            {
                Debug.LogError($"[CommanderManager] OnCommandersLoaded subscriber threw: {subEx}");
            }

            try
            {
                Debug.Log($"[CommanderManager] OnKingdomCommandersLoaded: {KingdomCommanders.Count} kingdom commanders loaded.");
                OnKingdomCommandersLoaded?.Invoke(KingdomCommanders);
            }
            catch (System.Exception subEx)
            {
                Debug.LogError($"[CommanderManager] OnKingdomCommandersLoaded subscriber threw: {subEx}");
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[CommanderManager] Failed to load commanders: {e}");
        }
    }

    public async UniTask FetchKingdomCommanders()
    {
        try
        {
            var kingdom = await ApiClient.Instance.Get<KingdomCommanderResponse>("/commanders/kingdom");
            KingdomCommanders = kingdom?.Commanders?.ToList() ?? new List<KingdomCommander>();
            Debug.Log($"[CommanderManager] Refreshed {KingdomCommanders.Count} kingdom commanders.");

            try
            {
                OnKingdomCommandersLoaded?.Invoke(KingdomCommanders);
            }
            catch (System.Exception subEx)
            {
                Debug.LogError($"[CommanderManager] OnKingdomCommandersLoaded subscriber threw: {subEx}");
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[CommanderManager] Failed to refresh kingdom commanders: {e}");
        }
    }

    public async UniTask<CommanderMedalCosts> GetMedalCosts(string commanderId)
    {
        return await ApiClient.Instance.Get<CommanderMedalCosts>($"/commanders/{commanderId}/medal-costs");
    }

    public async UniTask<KingdomCommander> UnlockCommander(string commanderId)
    {
        UnlockCommanderResponse response = await ApiClient.Instance.Post<UnlockCommanderResponse>(
            "/commanders/unlock", new { commanderId });

        if (response?.Commander != null) AddKingdomCommander(response.Commander);

        Inventory.Instance?.RefreshInventory();

        return response?.Commander;
    }

    public async UniTask<KingdomCommander> UpgradeStar(string kingdomCommanderId)
    {
        UnlockCommanderResponse response = await ApiClient.Instance.Post<UnlockCommanderResponse>(
            "/commanders/upgrade-star", new { kingdomCommanderId });

        if (response?.Commander != null) UpdateKingdomCommander(response.Commander);

        Inventory.Instance?.RefreshInventory();

        return response?.Commander;
    }

    public void AddKingdomCommander(KingdomCommander commander)
    {
        if (commander == null) return;

        int index = KingdomCommanders.FindIndex(existing => existing.CommanderId == commander.CommanderId);
        if (index >= 0) KingdomCommanders[index] = commander;
        else KingdomCommanders.Add(commander);

        OnCommanderUnlocked?.Invoke(commander);
    }

    public void UpdateKingdomCommander(KingdomCommander commander)
    {
        int index = KingdomCommanders.FindIndex(existing => existing.CommanderId == commander.CommanderId);
        if (index >= 0)
        {
            KingdomCommanders[index] = commander;
        }
        else
        {
            KingdomCommanders.Add(commander);
        }

        OnCommanderUpdated?.Invoke(commander);
    }

    public void ApplyCommanderProgress(CommanderProgressMessage progress)
    {
        if (progress == null) return;

        KingdomCommander commander = KingdomCommanders
            .Find(existing => existing.Id == progress.KingdomCommanderId);
        if (commander == null)
        {
            Debug.LogWarning($"[CommanderManager] Progress for unknown commander {progress.KingdomCommanderId}, refetching.");
            FetchKingdomCommanders().Forget();
            return;
        }

        commander.Level = progress.Level;
        commander.Experience = progress.Experience;

        OnCommanderProgress?.Invoke(commander, progress);
        OnCommanderUpdated?.Invoke(commander);
    }

    public async UniTask<CommanderTalentsResponse> FetchCommanderTalents(
        string kingdomCommanderId)
    {
        try
        {
            return await ApiClient.Instance.Get<CommanderTalentsResponse>(
                $"/commanders/talents/{kingdomCommanderId}");
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[CommanderManager] Failed to load talents for {kingdomCommanderId}: {e}");
            return null;
        }
    }

    public async UniTask<CommanderTalentsResponse> ApplyTalentAllocation(
        string kingdomCommanderId,
        List<TalentAllocationEntry> allocation)
    {
        try
        {
            return await ApiClient.Instance.Post<CommanderTalentsResponse>(
                "/commanders/talents/apply",
                new { kingdomCommanderId, allocation });
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[CommanderManager] Failed to apply talents for {kingdomCommanderId}: {e}");
            return null;
        }
    }
}
