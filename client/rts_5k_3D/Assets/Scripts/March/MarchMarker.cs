using System;
using UnityEngine;

[RequireComponent(typeof(MarchPathIndicator))]
public class MarchMarker : MonoBehaviour
{
    public enum ArmyRelation { Own, Ally, Hostile }

    public MarchData Data { get; private set; }

    public string MarchId => Data != null ? Data.id : null;
    public string AttackerKingdomId => Data != null ? Data.attackerKingdomId : null;
    public bool IsOwnMarch =>
        Data != null
        && AuthManager.Instance != null
        && Data.attackerKingdomId == AuthManager.Instance.KingdomId;

    public ArmyRelation Relation
    {
        get
        {
            if (IsOwnMarch) return ArmyRelation.Own;
            if (WorldMapManager.Instance != null
                && WorldMapManager.Instance.TryGetKingdom(AttackerKingdomId, out KingdomMarker kingdom)
                && SelectionRing.IsOwnAllianceTag(kingdom.Data?.allianceTag))
                return ArmyRelation.Ally;
            return ArmyRelation.Hostile;
        }
    }

    public const string NoFormation = "none";
    public const string SpearWall = "spear_wall";
    public const string Wedge = "wedge";

    public FormationState FormationState =>
        Data == null
            ? FormationState.Empty
            : FormationState.FromWire(Data.formation, Data.formationPhase, Data.formationPhaseEndsAt, Data.formationFacing);
    public string FormationPhase => FormationState.PhaseAt(ServerClock.UtcNow);
    public bool IsMoving => indicator != null && indicator.IsMoving;
    public bool IsAwaitingDeparture => indicator != null && indicator.IsAwaitingDeparture;
    public event Action<FormationState> FormationChanged;

    public bool CanForm(string formation) => Data != null && FormationRules.Supports(formation, Data.troops);

    public void SetFormationState(string formation, string phase, string endsAt, float facing)
    {
        if (Data == null) return;
        FormationState previous = FormationState;
        Data.formation = string.IsNullOrEmpty(formation) ? NoFormation : formation;
        Data.formationPhase = string.IsNullOrEmpty(phase) ? FormationState.None : phase;
        Data.formationPhaseEndsAt = endsAt ?? "";
        Data.formationFacing = facing;
        PushFormation(previous);
    }

    private void PushFormation(FormationState previous)
    {
        FormationState current = FormationState;
        TroopController?.SetFormationState(current);
        if (!current.SameAs(previous)) FormationChanged?.Invoke(current);
    }

    private const float InfoRefreshSeconds = 0.2f;
    private float nextInfoRefresh;
    private ArmyRelation? appliedRelation;

    private MarchPathIndicator indicator;
    private Combatant combatant;
    private FormationController troopController;

    private FormationController TroopController =>
        troopController != null
            ? troopController
            : troopController = GetComponentInChildren<FormationController>(true);

    private void Awake()
    {
        indicator = GetComponent<MarchPathIndicator>();
        combatant = GetComponent<Combatant>();
        combatant.OnCombatChanged += OnCombatChanged;
        combatant.OnTakeDamage += OnTookDamage;
    }

    private void OnDestroy()
    {
        if (combatant == null) return;
        combatant.OnCombatChanged -= OnCombatChanged;
        combatant.OnTakeDamage -= OnTookDamage;
    }

    private void OnCombatChanged(bool inCombat) => TroopController?.SetCombat(inCombat);

    private void OnTookDamage(Damage damage)
    {
        if (damage != null && damage.amount > 0 && damage.damageType != DamageType.Heal) TroopController?.PlayHit();
    }

    public void Init(MarchData march, bool isOwn, TroopVisualCatalog troopVisuals)
    {
        Debug.Log($"[MarchMarker] Initializing march {march.id}");
        Data = march;
        if (GetComponent<MarchTargetRings>() == null) gameObject.AddComponent<MarchTargetRings>();
        if (GetComponent<FormationAngleOverlay>() == null) gameObject.AddComponent<FormationAngleOverlay>();
        if (GetComponent<FormationProgressRing>() == null) gameObject.AddComponent<FormationProgressRing>();

        appliedRelation = null;
        RefreshRelation();
        indicator.SetStandoffRadius(march.standoffRadius);
        indicator.Begin(march);

        combatant.MarchDetailUI.SetCommanderIcon(march.commanderMarchIconKey);
        combatant.MarchDetailUI.ConfigureSkills(march.id, FindOwnCommander(march), isOwn);

        var troopController = TroopController;
        if (troopController != null)
        {
            troopController.SetCatalog(troopVisuals);
            troopController.SetLeaders(!string.IsNullOrEmpty(march.commanderId), !string.IsNullOrEmpty(march.lieutenantId));
            troopController.SetComposition(march.troops);
            troopController.SetFormationState(FormationState);
        }

        combatant.Initialize(march.id);
        RefreshDetailUI();
        nextInfoRefresh = 0f;
        if (!isOwn) combatant.MarchDetailUI?.SetInfoLine(null);
    }

    private void Update()
    {
        if (Data == null || Time.unscaledTime < nextInfoRefresh) return;
        nextInfoRefresh = Time.unscaledTime + InfoRefreshSeconds;
        RefreshRelation();
        if (!IsOwnMarch || combatant == null || combatant.MarchDetailUI == null) return;
        RefreshInfoLine();
    }

    private void RefreshRelation()
    {
        ArmyRelation relation = Relation;
        if (appliedRelation == relation) return;
        appliedRelation = relation;
        indicator.SetRelation(relation);
    }

    private void RefreshInfoLine()
    {
        string count = GetTotalHealthyTroops().ToString("N0");
        DateTime now = ServerClock.UtcNow;
        FormationState state = FormationState;
        string phase = state.PhaseAt(now);
        int seconds = Mathf.CeilToInt(state.SecondsLeftAt(now));
        string name = FormationDisplayName(state.Key);
        if (phase == FormationState.Forming)
            combatant.MarchDetailUI.SetInfoLine($"Forming {name} {seconds}s");
        else if (phase == FormationState.Unforming)
            combatant.MarchDetailUI.SetInfoLine($"Breaking {name} {seconds}s");
        else
            combatant.MarchDetailUI.SetInfoLine(count);
    }

    private static string FormationDisplayName(string key) => key == SpearWall ? "wall" : key == Wedge ? "wedge" : "formation";

    public static KingdomCommander FindOwnCommander(MarchData march)
    {
        if (march == null || string.IsNullOrEmpty(march.commanderId)) return null;
        return CommanderManager.Instance?.KingdomCommanders
            .Find(commander => commander.CommanderId == march.commanderId);
    }

    private void RefreshDetailUI()
    {
        if (combatant == null) return;

        bool inCombat = Data != null && Data.status == "battling";
        combatant.SetDetailUIVisible(IsOwnMarch || inCombat);
        combatant.SetCombat(inCombat);
    }

    public void BeginMove(MarchData march)
    {
        if (march == null) return;
        FormationState previousFormation = FormationState;
        Data = march;
        indicator.BeginMove(march);
        RefreshDetailUI();
        GetComponent<MarchTargetRings>()?.Refresh();
        PushFormation(previousFormation);
    }

    public void Reaim(MarchReaimedMessage msg)
    {
        if (Data == null || msg == null) return;
        Data.startX = msg.startX;
        Data.startY = msg.startY;
        Data.endX = msg.endX;
        Data.endY = msg.endY;
        Data.pathPoints = null;
        if (!string.IsNullOrEmpty(msg.status)) Data.status = msg.status;
        Data.stance = "normal";
        Data.departedAt = msg.departedAt;
        Data.arrivesAt = msg.arrivesAt;
        indicator.BeginMove(Data);
        RefreshDetailUI();
        if (!FormationRules.HoldsWhileMoving(Data.formation))
            SetFormationState(NoFormation, FormationState.None, "", Data.formationFacing);
    }

    public void Retime(MarchRetimedMessage msg)
    {
        if (Data == null || msg == null) return;
        Data.startX = msg.startX;
        Data.startY = msg.startY;
        Data.pathPoints = string.IsNullOrEmpty(msg.pathPoints) ? null : msg.pathPoints;
        Data.departedAt = msg.departedAt;
        Data.arrivesAt = msg.arrivesAt;
        if (!string.IsNullOrEmpty(msg.returnsAt)) Data.returnsAt = msg.returnsAt;
        indicator.BeginMove(Data);
    }

    public void UpdateStatus(string status, string returnsAt)
    {
        if (Data == null) return;
        Data.status = status;
        if (!string.IsNullOrEmpty(returnsAt)) Data.returnsAt = returnsAt;
        RefreshDetailUI();
    }

    public void UpdateTroops(MarchTroopRow[] troops)
    {
        if (Data == null) return;
        Data.troops = troops;
        TroopController?.SetComposition(troops);
    }

    public int GetTotalHealthyTroops()
    {
        if (Data?.troops == null) return 0;
        int total = 0;
        foreach (var row in Data.troops) total += row.count;
        return total;
    }
}

[System.Serializable]
public class MarchData
{
    public string id;
    public string attackerKingdomId;
    public string targetKingdomId;
    public string targetNodeId;
    public string followMarchId;
    public string targetNpcId;
    public string targetAllianceBuildingId;
    public string formation;
    public string formationPhase;
    public string formationPhaseEndsAt;
    public float formationFacing;
    public string commanderId;
    public string commanderMarchIconKey;
    public string lieutenantId;
    public string status;
    public string stance;
    public MarchTroopRow[] troops;
    public float startX;
    public float startY;
    public float endX;
    public float endY;
    public string pathPoints;
    public string departedAt;
    public string arrivesAt;
    public string returnsAt;
    public float speedUnitsPerSecond;
    public float standoffRadius;
}

[System.Serializable]
public class MarchTroopRow
{
    public string troopId;
    public string name;
    public string type;
    public string faction;
    public int tier;
    public int count;
    public int woundedCount;
    public float attackRange;
}

[System.Serializable]
public class MarchesResponse
{
    public MarchData[] marches;
}

[System.Serializable]
public class ActiveMarchSummary
{
    public string id;
    public string status;
    public string commander;
    public string lieutenant;
}

[System.Serializable]
public class ActiveMarchesResponse
{
    public ActiveMarchSummary[] marches;
}
