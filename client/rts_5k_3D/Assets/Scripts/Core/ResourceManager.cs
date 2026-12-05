using UnityEngine;
using System;
using System.Globalization;

public class ResourceManager : MonoBehaviour
{
    public static ResourceManager Instance { get; private set; }

    public KingdomResourcesMessage Latest { get; private set; }
    private DateTime serverTimeUtc;
    private bool hasSnapshot;

    public long Food { get; private set; }
    public long Wood { get; private set; }
    public long Stone { get; private set; }
    public long Iron { get; private set; }
    public long Gold { get; private set; }

    public event Action OnResourcesChanged;

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
    private static void Bootstrap()
    {
        if (Instance != null) return;
        var go = new GameObject(nameof(ResourceManager));
        go.AddComponent<ResourceManager>();
    }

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

    public void ApplySnapshot(KingdomResourcesMessage msg)
    {
        if (msg == null) return;
        Latest = msg;
        serverTimeUtc = ParseServerTime(msg.serverTime);
        hasSnapshot = true;
        Recompute();
    }

    private void Update()
    {
        if (hasSnapshot) Recompute();
    }

    private void Recompute()
    {
        double hours = (ServerClock.UtcNow - serverTimeUtc).TotalHours;
        if (hours < 0) hours = 0;

        long food = Extrapolate(Latest.food, Latest.foodPerHour, hours);
        long wood = Extrapolate(Latest.wood, Latest.woodPerHour, hours);
        long stone = Extrapolate(Latest.stone, Latest.stonePerHour, hours);
        long iron = Extrapolate(Latest.iron, Latest.ironPerHour, hours);
        long gold = Extrapolate(Latest.gold, Latest.goldPerHour, hours);

        if (food == Food && wood == Wood && stone == Stone && iron == Iron && gold == Gold)
            return;

        Food = food;
        Wood = wood;
        Stone = stone;
        Iron = iron;
        Gold = gold;

        if (OnResourcesChanged != null) OnResourcesChanged.Invoke();
    }

    private static long Extrapolate(long amount, int perHour, double hours)
    {
        return amount + (long)(perHour * hours);
    }

    public long GetAmount(Resource resource)
    {
        switch (resource)
        {
            case Resource.Food: return Food;
            case Resource.Wood: return Wood;
            case Resource.Stone: return Stone;
            case Resource.Iron: return Iron;
            default: return 0;
        }
    }

    private static DateTime ParseServerTime(string iso)
    {
        DateTime dt;
        if (DateTime.TryParse(
                iso,
                CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
                out dt))
        {
            return dt;
        }
        Debug.LogWarning($"[ResourceManager] Could not parse serverTime '{iso}', using now");
        return DateTime.UtcNow;
    }
}
