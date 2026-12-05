using UnityEngine;
using System;
using System.Collections;
using System.Collections.Generic;

public class Combatant : MonoBehaviour {
    [SerializeField] private GameObject popupContainer;
    [SerializeField] private MarchDetailUI marchDetailUI;

    public string combatantId;
    public event Action<Damage> OnTakeDamage;

    private NpcMarker npcMarker;
    private MarchMarker marchMarker;
    private CombatBadge badge;
    private bool isRegistered;

    private int maxTroops;
    private int currentTroops;
    public MarchDetailUI MarchDetailUI => marchDetailUI;

    private FormationController squad;
    private bool squadLooked;
    private static readonly List<Combatant> opponentScratch = new List<Combatant>();

    public bool IsNpc => npcMarker != null;
    public string KingdomId => marchMarker != null ? marchMarker.AttackerKingdomId : null;

    public float EngagementRadius {
        get {
            float radius = 0f;
            if (npcMarker != null) radius = npcMarker.StandoffRadius;
            else if (marchMarker?.Data != null) radius = marchMarker.Data.standoffRadius;
            if (!squadLooked) {
                squad = GetComponentInChildren<FormationController>(true);
                squadLooked = true;
            }
            if (squad != null) radius = Mathf.Max(radius, squad.FootprintRadius);
            return radius;
        }
    }

    public Combatant NearestOpponent() {
        BattleRoster.CollectOthers(combatantId, opponentScratch);
        Combatant best = null;
        float bestDistance = float.MaxValue;
        foreach (Combatant other in opponentScratch) {
            if (!IsHostileTo(other)) continue;
            float distance = (other.transform.position - transform.position).sqrMagnitude;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = other;
            }
        }
        return best;
    }

    public bool IsHostileTo(Combatant other) {
        if (other == null || other == this) return false;
        if (IsNpc || other.IsNpc) return !(IsNpc && other.IsNpc);
        string mine = KingdomId;
        string theirs = other.KingdomId;
        if (string.IsNullOrEmpty(mine) || string.IsNullOrEmpty(theirs)) return true;
        if (mine == theirs) return false;
        string myTag = AllianceTagOf(mine);
        return string.IsNullOrEmpty(myTag) || myTag != AllianceTagOf(theirs);
    }

    private static string AllianceTagOf(string kingdomId) {
        if (WorldMapManager.Instance != null && WorldMapManager.Instance.TryGetKingdom(kingdomId, out KingdomMarker kingdom))
            return kingdom.Data?.allianceTag;
        return null;
    }

    public bool InCombat { get; private set; }
    public int Rage { get; private set; }
    public int MaxRage { get; private set; } = 1;
    public event Action<bool> OnCombatChanged;
    public event Action<int, int> OnRageChanged;
    public event Action<BattleSkillCastEntry> OnSkillCast;
    public event Action<string> OnSkillCastRefused;
    public event Action<CombatantEffect[]> OnEffectsChanged;

    private CombatantEffect[] effects = Array.Empty<CombatantEffect>();
    private bool detailRequested;

    public CombatantEffect[] Effects => effects;

    public void SetDetailUIVisible(bool visible) {
        detailRequested = visible;
        ApplyDetailVisibility(true);
    }

    public void SetEffects(CombatantEffect[] next) {
        effects = next ?? Array.Empty<CombatantEffect>();
        MarchDetailUI?.SetEffects(effects);
        ApplyDetailVisibility(false);
        OnEffectsChanged?.Invoke(effects);
    }

    private void ApplyDetailVisibility(bool refreshBadge) {
        if (marchDetailUI == null) return;

        bool visible = detailRequested || effects.Length > 0;
        if (!refreshBadge && marchDetailUI.gameObject.activeSelf == visible) return;
        marchDetailUI.gameObject.SetActive(visible);
        EnsureBadge().SetVisible(visible);
    }

    private CombatBadge EnsureBadge() {
        if (badge != null) return badge;
        badge = GetComponent<CombatBadge>();
        if (badge == null) badge = gameObject.AddComponent<CombatBadge>();
        badge.Bind(this, marchDetailUI);
        return badge;
    }

    private void Awake() {
        npcMarker = GetComponent<NpcMarker>();
        marchMarker = GetComponent<MarchMarker>();
        if (marchDetailUI != null) EnsureBadge();
        EnsurePopupScaling();
    }

    private void EnsurePopupScaling() {
        if (popupContainer == null) return;
        if (popupContainer.GetComponentInParent<ConstantScreenSize>(true) != null) return;
        popupContainer.AddComponent<ConstantScreenSize>();
    }

    private void OnEnable() {
        TryRegister();
    }

    private void OnDisable() { 
        Unregister();
    }

    public void Initialize(string id) {
        combatantId = id;
        TryRegister();
    }

    public void TryRegister() {
        if (isRegistered) return;

        UpdateCombatantId();

        if (string.IsNullOrEmpty(combatantId)) {
            return;
        }

        CombatantRegistry.Register(this);
        isRegistered = true;
        SetEffects(CombatantEffectStore.Get(combatantId));
    }

    public void Unregister() {
        if (!isRegistered) return;
        
        CombatantRegistry.Unregister(this);
        BattleRoster.Forget(combatantId);
        isRegistered = false;
        Debug.Log($"[Combatant] Unregistered combatant: {combatantId}");
    }

    private void UpdateCombatantId() {
        if (marchMarker == null) marchMarker = GetComponent<MarchMarker>();

        if (npcMarker != null && !string.IsNullOrEmpty(npcMarker.NpcId)) {
            combatantId = npcMarker.NpcId;
        }
        else if (marchMarker != null && !string.IsNullOrEmpty(marchMarker.MarchId)) {
            combatantId = marchMarker.MarchId;
        }
    }

    public void ShowDamage(Damage damage) {
        if (popupContainer == null || damage == null || !damage.ShowsPopup) return;
        DamagePopupManager.Instance.SpawnDamagePopup(popupContainer.transform, Vector3.zero, damage);
    }

    public void TakeDamage(Damage damage) {
        OnTakeDamage?.Invoke(damage);
        ApplyCasualties(damage.amount);
        ShowDamage(damage);
    }

    public void TakeDamage(Damage[] hits, int turnMs) {
        if (hits == null || hits.Length == 0) return;

        if (hits.Length == 1 || turnMs <= 0) {
            foreach (Damage hit in hits) TakeDamage(hit);
            return;
        }

        StartCoroutine(TakeDamageAcrossTurn(hits, turnMs));
    }

    private IEnumerator TakeDamageAcrossTurn(Damage[] hits, int turnMs) {
        WaitForSeconds waitBetweenHits = new WaitForSeconds(turnMs / 1000f / hits.Length);

        for (int hitIndex = 0; hitIndex < hits.Length; hitIndex++) {
            TakeDamage(hits[hitIndex]);
            if (hitIndex < hits.Length - 1) yield return waitBetweenHits;
        }
    }

    public void Heal(int[] heals, int turnMs) {
        if (heals == null || heals.Length == 0) return;

        if (heals.Length == 1 || turnMs <= 0) {
            foreach (int amount in heals) ApplyHeal(amount);
            return;
        }

        StartCoroutine(HealAcrossTurn(heals, turnMs));
    }

    private IEnumerator HealAcrossTurn(int[] heals, int turnMs) {
        WaitForSeconds waitBetweenHeals = new WaitForSeconds(turnMs / 1000f / heals.Length);

        for (int healIndex = 0; healIndex < heals.Length; healIndex++) {
            ApplyHeal(heals[healIndex]);
            if (healIndex < heals.Length - 1) yield return waitBetweenHeals;
        }
    }

    private void ApplyHeal(int amount) {
        if (amount <= 0) return;

        EnsureMaxLocked();
        if (maxTroops > 0) {
            currentTroops = Mathf.Min(maxTroops, currentTroops + amount);
            MarchDetailUI?.TakeDamage(currentTroops, maxTroops);
        }

        if (popupContainer != null)
            DamagePopupManager.Instance.SpawnHealPopup(popupContainer.transform, Vector3.zero, amount);
    }

    public void SetCombat(bool inCombat) {
        InCombat = inCombat;
        if (!inCombat) {
            Rage = 0;
        }
        MarchDetailUI?.SetCombat(inCombat);
        OnCombatChanged?.Invoke(inCombat);
        if (!inCombat) OnRageChanged?.Invoke(Rage, MaxRage);
    }

    public void ShowSkillCast(BattleSkillCastEntry cast) {
        MarchDetailUI?.ShowSkillCast(cast);
        if (cast != null && popupContainer != null && DamagePopupManager.Instance != null)
            DamagePopupManager.Instance.SpawnSkillPopup(popupContainer.transform, cast.skillName);
        OnSkillCast?.Invoke(cast);
    }

    public void ShowSkillTrigger(string skillName) {
        if (string.IsNullOrEmpty(skillName) || popupContainer == null || DamagePopupManager.Instance == null) return;
        DamagePopupManager.Instance.SpawnSkillPopup(popupContainer.transform, skillName);
    }

    public void ShowDebuff(string debuff) {
        if (string.IsNullOrEmpty(debuff) || popupContainer == null || DamagePopupManager.Instance == null) return;
        string label = char.ToUpperInvariant(debuff[0]) + debuff.Substring(1);
        DamagePopupManager.Instance.SpawnDebuffPopup(popupContainer.transform, label);
    }

    public void OnSkillCastRejected(string error) {
        MarchDetailUI?.OnSkillCastRejected(error);
        OnSkillCastRefused?.Invoke(error);
    }

    public void SetRage(int rage, int maxRage) {
        Rage = rage;
        MaxRage = Mathf.Max(1, maxRage);
        MarchDetailUI?.SetRage(rage, maxRage);
        OnRageChanged?.Invoke(Rage, MaxRage);
    }

    public void ResetHealth() {
        maxTroops = 0;
        currentTroops = 0;
        EnsureMaxLocked();
        MarchDetailUI?.ResetHealth();
    }

    private void ApplyCasualties(int amount) {
        EnsureMaxLocked();
        if (maxTroops <= 0) return;

        currentTroops = Mathf.Max(0, currentTroops - amount);
        MarchDetailUI?.TakeDamage(currentTroops, maxTroops);
    }

    private void EnsureMaxLocked() {
        if (maxTroops > 0) return;
        int total = ReadTroopTotal();
        if (total <= 0) return;
        maxTroops = total;
        currentTroops = total;
    }

    private int ReadTroopTotal() {
        if (marchMarker == null) marchMarker = GetComponent<MarchMarker>();

        if (npcMarker != null) return npcMarker.GetTotalHealthyTroops();
        if (marchMarker != null) return marchMarker.GetTotalHealthyTroops();
        return 0;
    }
}