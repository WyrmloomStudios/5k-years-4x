using UnityEngine;
using UnityEngine.Pool;
using TMPro;

public class DamagePopupManager : MonoBehaviour {
    public static DamagePopupManager Instance { get; private set; }

    [SerializeField] private DamagePopup damagePopupPrefab;
    [Tooltip("Green \"+N\" popups for heals. Falls back to the damage popup if unset.")]
    [SerializeField] private DamagePopup healPopupPrefab;
    [Tooltip("Critical hits: pops in place, hovers and fades. Falls back to the damage popup if unset.")]
    [SerializeField] private DamagePopup critPopupPrefab;
    [SerializeField] private Transform poolContainer;
    [SerializeField] private int defaultCapacity = 20;
    [SerializeField] private int maxPoolSize = 100;

    [Header("Skill casts")]
    [SerializeField] private Color skillPopupColor = new Color(0.776f, 0.565f, 0.247f, 1f);
    [SerializeField] private float skillPopupFontScale = 1.3f;
    [SerializeField] private float skillPopupRiseSeconds = 2.2f;
    [SerializeField] private float skillPopupRiseDistance = 1f;
    [SerializeField] private Vector3 skillPopupOffset = new Vector3(0f, 0.5f, 0f);

    [Header("Debuffs")]
    [SerializeField] private Color debuffPopupColor = new Color(0.62f, 0.36f, 0.86f, 1f);
    [SerializeField] private float debuffPopupFontScale = 1.15f;
    [SerializeField] private float debuffPopupFallSeconds = 1.8f;
    [SerializeField] private float debuffPopupFallDistance = 0.8f;
    [SerializeField] private Vector3 debuffPopupOffset = new Vector3(0f, 1.4f, 0f);
    [Tooltip("Delay between debuff labels that land on the same army in the same frame, so they fall one after another instead of overlapping.")]
    [SerializeField] private float debuffPopupStagger = 0.4f;

    [Header("Scatter")]
    [Tooltip("Normal hits stack straight up this many times before spilling into columns to the sides.")]
    [SerializeField] private int stackRows = 4;
    [Tooltip("Vertical gap between stacked hits, in world units.")]
    [SerializeField] private float stackStep = 0.35f;
    [Tooltip("Horizontal gap between side columns, in world units.")]
    [SerializeField] private float scatterSpread = 0.6f;
    [Tooltip("Delay per popup when several land on the SAME frame, so simultaneous hits cascade instead of appearing as one block.")]
    [SerializeField] private float scatterStagger = 0.06f;

    private ObjectPool<DamagePopup> pool;
    private ObjectPool<DamagePopup> healPool;
    private ObjectPool<DamagePopup> critPool;
    private Camera cachedCamera;

    private void Awake() {
        Instance = this;

        pool = CreatePool(damagePopupPrefab);
        healPool = CreatePool(healPopupPrefab != null ? healPopupPrefab : damagePopupPrefab);
        critPool = CreatePool(critPopupPrefab != null ? critPopupPrefab : damagePopupPrefab);
    }

    private ObjectPool<DamagePopup> CreatePool(DamagePopup prefab) {
        return new ObjectPool<DamagePopup>(
            createFunc: () => Instantiate(prefab, poolContainer),
            actionOnGet: (popup) => popup.gameObject.SetActive(true),
            actionOnRelease: (popup) => popup.gameObject.SetActive(false),
            actionOnDestroy: (popup) => Destroy(popup.gameObject),
            collectionCheck: false,
            defaultCapacity: defaultCapacity,
            maxSize: maxPoolSize
        );
    }

    public void SpawnHealPopup(Transform targetParent, Vector3 localOffset, int amount) {
        Spawn(healPool, targetParent, localOffset, new Damage(DamageType.Heal, amount));
    }

    public void SpawnDamagePopup(Transform targetParent, Vector3 localOffset, Damage damage) {
        bool isCrit = damage.isCrit && string.IsNullOrEmpty(damage.outcome);
        Spawn(isCrit ? critPool : pool, targetParent, localOffset, damage, scatter: !isCrit);
    }

    public void SpawnSkillPopup(Transform targetParent, string skillName) {
        if (string.IsNullOrEmpty(skillName)) return;

        DamagePopup popup = pool.Get();
        popup.transform.SetParent(targetParent, false);
        popup.PlayText(skillName, skillPopupColor, skillPopupFontScale, skillPopupRiseSeconds, skillPopupRiseDistance, skillPopupOffset, 0f, (returnedPopup) => {
            returnedPopup.transform.SetParent(poolContainer);
            pool.Release(returnedPopup);
        });
    }

    public void SpawnDebuffPopup(Transform targetParent, string label) {
        if (string.IsNullOrEmpty(label)) return;

        DamagePopupAnchor anchor = GetAnchor(targetParent);
        anchor.AdvanceSpawn();
        float startDelay = anchor.SameFrameIndex * debuffPopupStagger;

        DamagePopup popup = pool.Get();
        popup.transform.SetParent(targetParent, false);
        popup.PlayText(label, debuffPopupColor, debuffPopupFontScale, debuffPopupFallSeconds, -debuffPopupFallDistance, debuffPopupOffset, startDelay, (returnedPopup) => {
            returnedPopup.transform.SetParent(poolContainer);
            pool.Release(returnedPopup);
        });
    }

    private void Spawn(ObjectPool<DamagePopup> fromPool, Transform targetParent, Vector3 localOffset, Damage damage, bool scatter = true) {
        DamagePopup popup = fromPool.Get();
        popup.transform.SetParent(targetParent, false);

        DamagePopupAnchor anchor = GetAnchor(targetParent);
        anchor.AdvanceSpawn();

        int slotIndex = scatter ? anchor.AcquireSlot() : -1;
        Vector3 scatterOffset = scatter ? GetScatterOffset(targetParent, slotIndex) : Vector3.zero;
        float startDelay = anchor.SameFrameIndex * scatterStagger;

        popup.Play(damage, localOffset + scatterOffset, startDelay, (returnedPopup) => {
            if (anchor != null) anchor.ReleaseSlot(slotIndex);
            returnedPopup.transform.SetParent(poolContainer);
            fromPool.Release(returnedPopup);
        });
    }

    private DamagePopupAnchor GetAnchor(Transform targetParent) {
        DamagePopupAnchor anchor = targetParent.GetComponent<DamagePopupAnchor>();
        if (anchor == null) {
            anchor = targetParent.gameObject.AddComponent<DamagePopupAnchor>();
        }

        return anchor;
    }

    private Vector3 GetScatterOffset(Transform targetParent, int slotIndex) {
        if (slotIndex <= 0) return Vector3.zero;

        int rows = Mathf.Max(1, stackRows);
        int column = slotIndex / rows;
        int row = slotIndex % rows;
        int side = column % 2 == 1 ? 1 : -1;
        int distance = (column + 1) / 2;
        float horizontal = column == 0 ? 0f : side * distance * scatterSpread;
        float vertical = row * stackStep;

        if (cachedCamera == null) {
            cachedCamera = Camera.main;
        }

        Vector3 cameraRight = cachedCamera != null ? cachedCamera.transform.right : Vector3.right;
        Vector3 worldOffset = cameraRight * horizontal + Vector3.up * vertical;
        return targetParent.InverseTransformVector(worldOffset);
    }
}