using System;
using UnityEngine;
using UnityEngine.AddressableAssets;    
using UnityEngine.UI;
using UnityEngine.ResourceManagement.AsyncOperations;
using UnityEngine.EventSystems;
using TMPro;

public class NpcMarker : MonoBehaviour
{
    public string NpcId { get; private set; }
    public float StandoffRadius { get; private set; }
    public string NpcType { get; private set; }
    public string Classification { get; private set; }
    public string Name { get; private set; }
    public string Description { get; private set; }
    public string PortraitKey { get; private set; }
    public int Level { get; private set; }
    public int Tier { get; private set; }
    public string Status { get; private set; }
    public float MapX { get; private set; }
    public float MapY { get; private set; }
    public float WorldX { get; private set; }
    public float WorldZ { get; private set; }

    [SerializeField] private SelectionRing selectionRing;
    [SerializeField] private TextMeshProUGUI npcMarchLevel;

    public static event Action<NpcMarker> OnNpcClicked;

    public Sprite marchPortrait;
    public Troop[] troops;
    private AsyncOperationHandle<Sprite> portraitHandle;
    private EnemyArmySelectable enemyArmySelectable;
    private FormationController formation;
    private NpcAnimator bodyAnimator;
    private Combatant combatant;

    public void Init(NpcData data)
    {
        NpcId = data.id;
        StandoffRadius = data.standoffRadius;
        NpcType = data.type;
        Classification = data.classification;
        Name = data.name;
        Description = data.description;
        PortraitKey = data.portraitKey;
        Level = data.level;
        Tier = data.tier;
        Status = data.status;
        MapX = data.mapX;
        MapY = data.mapY;
        WorldX = transform.position.x;
        troops = data.troops;
        WorldZ = transform.position.z;
        gameObject.name = $"NPC_{data.type}_T{data.tier}";

        if (selectionRing != null)
        {
            selectionRing.SetStandoffDistance(data.standoffRadius);
            selectionRing.SetStance(SelectionRing.Stance.Hostile);
        }

        if (npcMarchLevel != null) npcMarchLevel.text = Level.ToString();

        if (data.portraitKey != null)
        {
            LoadPortrait($"Assets/npcs/portraits/{data.portraitKey}");
        }

        enemyArmySelectable = GetComponent<EnemyArmySelectable>();
        combatant = GetComponent<Combatant>();
        combatant.Initialize(NpcId);
        BindFormation();
        BindBodyAnimator();
        formation?.SetComposition(ToRows(troops));

        RefreshDetailUI(data.engagedKingdomIds);
    }

    private NpcAnimator BodyAnimator()
    {
        if (bodyAnimator == null) bodyAnimator = GetComponentInChildren<NpcAnimator>(true);
        return bodyAnimator;
    }

    private void BindFormation()
    {
        if (formation != null) return;
        formation = GetComponentInChildren<FormationController>(true);
        if (formation == null) return;
        TroopVisualCatalog catalog = MarchManager.Instance != null ? MarchManager.Instance.TroopVisualCatalog : null;
        if (catalog != null) formation.SetCatalog(catalog);
        else Debug.LogWarning($"[NpcMarker] {NpcId} has no TroopVisualCatalog; MarchManager is missing or unwired");
        if (combatant != null)
        {
            combatant.OnCombatChanged += formation.SetCombat;
            combatant.OnTakeDamage += OnTookDamage;
        }
    }

    private void BindBodyAnimator()
    {
        NpcAnimator body = BodyAnimator();
        if (body == null || combatant == null) return;
        combatant.OnCombatChanged -= body.SetCombat;
        combatant.OnCombatChanged += body.SetCombat;
        body.SetCombat(combatant.InCombat);
    }

    public float PlayDeath()
    {
        moving = false;
        formation?.SetMoving(false);
        NpcAnimator body = BodyAnimator();
        return body != null ? body.PlayDeath() : 0f;
    }

    private void OnTookDamage(Damage damage)
    {
        if (damage != null && damage.amount > 0) formation?.PlayHit();
    }

    private static MarchTroopRow[] ToRows(Troop[] source)
    {
        if (source == null) return System.Array.Empty<MarchTroopRow>();
        MarchTroopRow[] rows = new MarchTroopRow[source.Length];
        for (int index = 0; index < source.Length; index++)
        {
            Troop troop = source[index];
            rows[index] = new MarchTroopRow
            {
                troopId = troop.TroopId,
                name = troop.Name,
                type = string.IsNullOrEmpty(troop.TroopType) ? troop.Type : troop.TroopType,
                faction = troop.Faction,
                tier = troop.Tier,
                count = troop.Healthy,
                woundedCount = troop.Wounded,
            };
        }
        return rows;
    }

    public void UpdateStatus(string status, string[] engagedKingdomIds = null)
    {
        Status = status;
        RefreshDetailUI(engagedKingdomIds);
    }

    private Vector3 moveFrom;
    private Vector3 moveTo;
    private float moveStartTime;
    private float moveDuration;
    private bool moving;

    public void MoveTo(float mapX, float mapY, float durationSeconds)
    {
        if (WorldMapManager.Instance == null) return;
        MapX = mapX;
        MapY = mapY;
        moveFrom = transform.position;
        moveTo = WorldMapManager.Instance.CoordToWorldPos(mapX, mapY);
        moveTo.y = moveFrom.y;
        moveStartTime = Time.time;
        moveDuration = Mathf.Max(0.01f, durationSeconds);
        moving = true;
        formation?.SetMoving(true);
        BodyAnimator()?.SetMoving(true);
    }

    private void Update()
    {
        if (!moving) return;
        float progress = Mathf.Clamp01((Time.time - moveStartTime) / moveDuration);
        transform.position = Vector3.Lerp(moveFrom, moveTo, progress);
        WorldX = transform.position.x;
        WorldZ = transform.position.z;
        if (progress >= 1f)
        {
            moving = false;
            formation?.SetMoving(false);
            BodyAnimator()?.SetMoving(false);
        }
    }

    private void RefreshDetailUI(string[] engagedKingdomIds)
    {
        MarchDetailUI detailUI = combatant != null ? combatant.MarchDetailUI : null;
        if (detailUI == null) return;

        bool inCombat = Status == "engaging" && IsOwnKingdomEngaged(engagedKingdomIds);
        if (inCombat) detailUI.SetPortrait(marchPortrait);
        else combatant.ResetHealth();

        combatant.SetDetailUIVisible(inCombat);
        combatant.SetCombat(inCombat);
    }

    private bool IsOwnKingdomEngaged(string[] engagedKingdomIds)
    {
        if (engagedKingdomIds == null || AuthManager.Instance == null) return false;

        string ownKingdomId = AuthManager.Instance.KingdomId;
        if (string.IsNullOrEmpty(ownKingdomId)) return false;

        foreach (string kingdomId in engagedKingdomIds) {
            if (kingdomId == ownKingdomId) return true;
        }
        return false;
    }

    public void UpdateTroops(MarchTroopRow[] rows)
    {
        if (rows == null) return;
        if (troops != null)
        {
            foreach (MarchTroopRow row in rows)
            {
                if (row == null) continue;
                foreach (Troop troop in troops)
                {
                    if (troop == null || troop.TroopId != row.troopId) continue;
                    troop.Healthy = row.count;
                    troop.Wounded = row.woundedCount;
                }
            }
        }
        formation?.SetComposition(rows);
    }

    public int GetTotalHealthyTroops()
    {
        if (troops == null) return 0;
        int total = 0;
        foreach (var t in troops) total += t.Healthy;
        return total;
    }

    private void OnMouseDown() {
       if (SelectionManager.IsPointerOverUI()) return;
       SelectionManager.Instance.Select(GetComponent<Selectable>());
    }

    public void SetSelected(bool selected)
    {
        if (selectionRing != null)
            selectionRing.gameObject.SetActive(selected);

    }

    public void LoadPortrait(string key) {
        if (portraitHandle.IsValid()) {
            Addressables.Release(portraitHandle);
        }

        portraitHandle = Addressables.LoadAssetAsync<Sprite>(key);
        portraitHandle.Completed += handle => {
            if (handle.Status == AsyncOperationStatus.Succeeded) {
                marchPortrait = handle.Result;
                if (combatant != null && combatant.MarchDetailUI != null)
                    combatant.MarchDetailUI.SetPortrait(marchPortrait);
            } else {
                Debug.LogError($"Failed to load portrait for key: {key}");
            }
        };
    }

    private void OnDestroy() {
        if (portraitHandle.IsValid()) {
            Addressables.Release(portraitHandle);
        }
        if (combatant != null && formation != null) {
            combatant.OnCombatChanged -= formation.SetCombat;
            combatant.OnTakeDamage -= OnTookDamage;
        }
        if (combatant != null && bodyAnimator != null) combatant.OnCombatChanged -= bodyAnimator.SetCombat;
    }
}

[Serializable]
public class NpcData
{
    public string id;
    public string type;
    public int tier;
    public string classification;
    public string name;
    public string description;
    public string portraitKey;
    public string prefabKey;
    public int level;
    public string status;
    public float mapX;
    public float mapY;
    public float standoffRadius;
    public Troop[] troops;
    public string[] engagedKingdomIds;
    public float worldX;
    public float worldZ;
}

[Serializable]
public class NpcsResponse
{
    public NpcData[] npcs;
}
