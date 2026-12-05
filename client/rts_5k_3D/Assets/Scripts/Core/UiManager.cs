using UnityEngine;
using UnityEngine.Pool;
using System.Collections.Generic;

public class UiManager : MonoBehaviour
{
    public static UiManager Instance { get; private set; }

    [SerializeField] private List<PoolConfig> poolConfigs;

    [Header("Refrences")]
    [SerializeField] private CommanderDetailPage commanderDetailPage;
    [SerializeField] public MarchConfirmUI marchConfirmUI;

    [Header("Scene UI")]
    [SerializeField] private List<GameObject> kingdomOnlyGroup;
    [SerializeField] private List<GameObject> worldMapOnlyGroup;

    private Dictionary<string, ObjectPool<GameObject>> pools = new Dictionary<string, ObjectPool<GameObject>>();

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;

        InitializePools();
    }

    private void OnEnable()
    {
        SceneSwapper.OnContentSceneChanged += ApplySceneUIChanges;
    }

    private void OnDisable()
    {
        SceneSwapper.OnContentSceneChanged -= ApplySceneUIChanges;
    }

    private void InitializePools()
    {
        foreach (var config in poolConfigs)
        {
            var poolKey = config.key;
            var prefab = config.prefab;

            pools[poolKey] = new ObjectPool<GameObject>(
                createFunc: () => Instantiate(prefab, config.poolContainer),
                actionOnGet: (obj) => obj.SetActive(true),
                actionOnRelease: (obj) => obj.SetActive(false),
                actionOnDestroy: (obj) => Destroy(obj),
                collectionCheck: false,
                defaultCapacity: config.defaultCapacity,
                maxSize: config.maxPoolSize
            );
        }
    }

    public T GetItem<T>(string key) where T : Component
    {
        if (pools.TryGetValue(key, out var pool))
        {
            GameObject obj = pool.Get();
            return obj.GetComponent<T>();
        }
        
        Debug.LogError($"Pool with key {key} not found!");
        return null;
    }

    public void ReleaseItem(string key, GameObject obj)
    {
        if (pools.TryGetValue(key, out var pool))
        {
            pool.Release(obj);
        }
    }

    private void ApplySceneUIChanges(string scene)
    {
        foreach (var group in kingdomOnlyGroup)
        {
            group.SetActive(scene == SceneSwapper.KingdomScene);
        }
        foreach (var group in worldMapOnlyGroup)
        {
            group.SetActive(scene == SceneSwapper.WorldMapScene);
        }

        if (scene == SceneSwapper.WorldMapScene) {
            marchConfirmUI = FindAnyObjectByType<MarchConfirmUI>(FindObjectsInactive.Include);
        } else {
            marchConfirmUI = null;
        }
    }

}

[System.Serializable]
public class PoolConfig
{
    public string key;
    public GameObject prefab;
    public Transform poolContainer;
    public int defaultCapacity = 10;
    public int maxPoolSize = 20;
}