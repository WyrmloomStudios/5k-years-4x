using UnityEngine;
using System;
using Cysharp.Threading.Tasks;
using System.Collections.Generic;
using Newtonsoft.Json;
using System.Linq;

public class TroopManager : MonoBehaviour, ILoadable
{
    public static TroopManager Instance { get; private set; }
    public Dictionary<string, Troop> Troops { get; } = new Dictionary<string, Troop>();

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;
        DontDestroyOnLoad(gameObject);
    }

    public string LoadLabel => "Troops";
    public float LoadWeight => 1f;

    public async UniTask LoadAsync(IProgress<float> progress)
    {
        await LoadTroops();
        progress?.Report(1f);
    }

    private async UniTask LoadTroops()
    {
        try
        {
            var response = await ApiClient.Instance.Get<TroopsResponse>("/troops");
            if (response?.Troops == null) return;

            foreach (var troop in response.Troops)
            {
                if (string.IsNullOrEmpty(troop.Name)) continue;
                Troops[troop.Name] = troop;
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError($"Failed to load troops: {e.Message}");
        }

    }

    public void SetKingdomTroops(KingdomTroopRow[] rows)
    {
        if (rows == null) return;
        Troops.Clear();
        foreach (var row in rows)
        {
            if (string.IsNullOrEmpty(row.name)) continue;
            Troops[row.name] = new Troop
            {
                TroopId = row.troopId,
                Name = row.name,
                Type = row.type,
                Healthy = row.count,
                Wounded = row.woundedCount,
            };
        }

        Debug.Log($"Set {Troops.Count} troops");
        Debug.Log(JsonConvert.SerializeObject(Troops));
    }

    public void UpdateTroopAmount(string troopName, int count, bool isWounded)
    {
        if (!Troops.TryGetValue(troopName, out var troop))
        {
            Debug.LogWarning(
                $"[GameManager] Delta for unknown troop '{troopName}' ignored. " +
                "Initial /troops load may have failed or server sent an unseen type.");
            return;
        }

        if (count >= 0) troop.Add(count, isWounded);
        else troop.Remove(Mathf.Abs(count), isWounded);

        if (troop.Total <= 0) Troops.Remove(troopName);
    }

    public Troop[] GetTroops() {
        return Troops.Values.ToArray();
    }
}