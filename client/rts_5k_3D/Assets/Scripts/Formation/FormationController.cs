using System.Collections;
using System.Collections.Generic;
using UnityEngine;

public class FormationController : MonoBehaviour
{
    [Header("Troops")]
    [Tooltip("Parent the troop visuals are spawned under. Leave null to use this transform.")]
    [SerializeField] private Transform troopContainer;
    [Tooltip("Troop models shown = sqrt(peak troops) / this. At 10: one model for 100 men, 10 for 10k, 32 for 100k.")]
    [SerializeField] private float troopsSqrtPerModel = 10f;
    [Tooltip("Cap on troop models per march whatever its size; leaders come on top.")]
    [SerializeField] private int maxTroopModels = 32;
    [Tooltip("Bodies a full wipe leaves = sqrt(peak troops) × this, capped below.")]
    [SerializeField] private float bodiesPerSqrtTroops = 1f;
    [Tooltip("Cap on bodies one march can leave over its whole life.")]
    [SerializeField] private int maxBodiesPerMarch = 400;

    [Header("Formation")]
    [Tooltip("Troops per rank (row across the direction of travel). Extra troops form additional ranks behind.")]
    [SerializeField] private int troopsPerRank = 3;
    [Tooltip("Local-space distance between neighbouring troops across a rank (left to right).")]
    [UnityEngine.Serialization.FormerlySerializedAs("spacing")]
    [SerializeField] private float fileSpacing = 0.8f;
    [Tooltip("Local-space distance between ranks (front to back).")]
    [SerializeField] private float rankSpacing = 0.8f;
    [Tooltip("Deterministic per-troop positional jitter so the grid doesn't look stamped. 0 = perfect grid.")]
    [SerializeField] private float formationJitter = 0.06f;
    [Tooltip("Scale applied to the commander and lieutenant stand-ins so they read as leaders in front of the block.")]
    [SerializeField] private float leaderScale = 1.2f;

    [Header("Grounding")]
    [Tooltip("Measure each spawned visual's renderer bounds and lift it so its lowest point rests on the ground plane. Handles prefabs whose pivot isn't at the feet without editing the prefabs.")]
    [SerializeField] private bool alignFeetToGround = true;
    [Tooltip("Extra lift applied after grounding, for models that should hover slightly or sink into the dirt.")]
    [SerializeField] private float footOffset = 0f;

    [Header("Movement")]
    [Tooltip("How fast the formation and its troops turn to face the direction of travel, degrees/sec.")]
    [SerializeField] private float turnSpeed = 240f;
    [Tooltip("Per-rank turn falloff. 0 = whole block turns together; higher = rank 1 swings first, rank 2 follows it, etc. Seats stay rigid either way.")]
    [SerializeField] private float rankFollowLag = 0.45f;

    [Header("Animation")]
    [Tooltip("Animator bool set true while the troop is walking (unit moving OR re-forming after a turn). Only used on troops that have an Animator.")]
    [SerializeField] private string marchingBoolParam = "IsMarching";
    [Tooltip("Animator bool set true while the march is in a battle; the controller loops combat idle and attacks.")]
    [SerializeField] private string combatBoolParam = "InCombat";
    [Tooltip("Animator trigger fired on a random share of troops when the march takes a hit.")]
    [SerializeField] private string hitTriggerParam = "Hit";
    [Tooltip("Animator trigger fired per troop each time it swings.")]
    [SerializeField] private string attackTriggerParam = "Attack";
    [Tooltip("Animator int rolled per swing (0 or 1) so neighbours mix their attack animations.")]
    [SerializeField] private string variantIntParam = "Variant";
    [Tooltip("Seconds between one troop's swings once it has reached the enemy.")]
    [SerializeField] private float attackIntervalSeconds = 1.6f;
    [Tooltip("Random extra delay added to each swing so the line never attacks in unison.")]
    [SerializeField] private float attackIntervalJitter = 0.6f;

    [Header("Charge")]
    [Tooltip("World units per second a troop runs toward the enemy line, and back to its seat when the fight ends.")]
    [SerializeField] private float chargeSpeed = 2.5f;
    [Tooltip("Per-troop random spread on charge speed (0.25 = 75%..125%) so the line arrives ragged instead of together.")]
    [SerializeField] private float chargeSpeedJitter = 0.25f;
    [Tooltip("Gap kept between the enemy's engagement edge and the front rank's strike slots.")]
    [SerializeField] private float strikeGap = 0.35f;
    [Tooltip("Rows the squad flattens into at the enemy; fewer rows means a wider line along the contact arc.")]
    [SerializeField] private int contactRows = 2;
    [Tooltip("Shoulder-to-shoulder spacing along the contact arc.")]
    [SerializeField] private float contactFileSpacing = 0.6f;
    [Tooltip("Depth between contact rows pressed against the enemy.")]
    [SerializeField] private float contactRankSpacing = 0.45f;
    [Tooltip("How far around the enemy's edge the line may wrap, in degrees each side of the approach direction.")]
    [SerializeField] private float maxWrapDegrees = 70f;
    [Tooltip("Archers and siege hold at this fraction of their attack range from the enemy edge, so they sit safely inside it.")]
    [Range(0.2f, 1f)]
    [SerializeField] private float rangedRangeFraction = 0.9f;
    [Tooltip("Seconds between re-picking the nearest hostile army while fighting.")]
    [SerializeField] private float opponentRefreshSeconds = 0.5f;

    [Header("Spear Wall")]
    [Tooltip("Shoulder-to-shoulder spacing of spearmen in the wall.")]
    [SerializeField] private float wallFileSpacing = 0.42f;
    [Tooltip("Depth between the wall's ranks.")]
    [SerializeField] private float wallRankSpacing = 0.36f;
    [Tooltip("Ranks of spearmen in the wall; small squads use one.")]
    [SerializeField] private int wallRanks = 2;
    [Tooltip("Gap between the wall and the troops sheltering behind it.")]
    [SerializeField] private float wallSupportGap = 0.55f;
    [Tooltip("Degrees per second the braced wall wheels to face the enemy.")]
    [SerializeField] private float braceTurnSpeed = 90f;
    [Tooltip("World distance past the enemy's edge within which braced melee troops strike; beyond it they hold and wait.")]
    [SerializeField] private float wallStrikeReach = 1.2f;

    [Header("Wedge")]
    [Tooltip("Side-to-side spacing between riders in the same row of the wedge.")]
    [SerializeField] private float wedgeFileSpacing = 0.6f;
    [Tooltip("Depth between the wedge's rows; with the file spacing this sets how sharp the point is.")]
    [SerializeField] private float wedgeRankSpacing = 0.55f;
    [Tooltip("Gap between the back of the wedge and any non-cavalry trailing behind it.")]
    [SerializeField] private float wedgeTrailGap = 0.6f;

    private const string WedgeKey = "wedge";

    private FormationState formationState = FormationState.Empty;
    private string lastFormationPhase = FormationState.None;
    private Quaternion braceRotation;
    private bool hasBraceRotation;

    public void SetFormationState(FormationState state)
    {
        if (state.SameAs(formationState)) return;
        formationState = state;
        ComputeFormationSeats();
    }

    private Quaternion FacingRotation(float facingRadians, Quaternion fallback)
    {
        WorldMapManager map = WorldMapManager.Instance;
        if (map == null) return fallback;
        Vector3 origin = map.CoordToWorldPos(0f, 0f);
        Vector3 ahead = map.CoordToWorldPos(Mathf.Cos(facingRadians), Mathf.Sin(facingRadians));
        Vector3 direction = ahead - origin;
        direction.y = 0f;
        return direction.sqrMagnitude > 0.0001f ? Quaternion.LookRotation(direction) : fallback;
    }

    private void ComputeFormationSeats()
    {
        if (formationState.Key == WedgeKey) ComputeWedgeSeats();
        else ComputeWallSeats();
    }

    private void ComputeWedgeSeats()
    {
        List<TroopEntry> riders = new List<TroopEntry>();
        List<TroopEntry> leaders = new List<TroopEntry>();
        List<TroopEntry> trailing = new List<TroopEntry>();
        foreach (TroopEntry troop in troops)
        {
            if (troop.troopType == "cavalry") riders.Add(troop);
            else if (troop.troopType == "leader") leaders.Add(troop);
            else trailing.Add(troop);
        }
        if (riders.Count == 0)
        {
            foreach (TroopEntry troop in troops) troop.formationLocal = troop.seatLocal;
            return;
        }

        List<TroopEntry> wedge = new List<TroopEntry> { riders[0] };
        wedge.AddRange(leaders);
        for (int riderIndex = 1; riderIndex < riders.Count; riderIndex++) wedge.Add(riders[riderIndex]);

        int rows = 0;
        for (int placed = 0; placed < wedge.Count; rows++) placed += rows + 1;
        int trailingRows = Mathf.CeilToInt(trailing.Count / (float)Mathf.Max(1, troopsPerRank));
        float depth = (rows - 1) * wedgeRankSpacing;
        if (trailingRows > 0) depth += wedgeTrailGap + (trailingRows - 1) * rankSpacing;
        float front = depth * 0.5f;

        int wedgeIndex = 0;
        for (int row = 0; wedgeIndex < wedge.Count; row++)
        {
            int inRow = Mathf.Min(row + 1, wedge.Count - wedgeIndex);
            for (int file = 0; file < inRow; file++, wedgeIndex++)
            {
                TroopEntry rider = wedge[wedgeIndex];
                float x = (file - (inRow - 1) * 0.5f) * wedgeFileSpacing;
                rider.formationLocal = new Vector3(x, rider.seatLocal.y, front - row * wedgeRankSpacing);
            }
        }

        float trailFront = front - (rows - 1) * wedgeRankSpacing - wedgeTrailGap;
        PlaceRow(trailing, Mathf.Max(1, troopsPerRank), fileSpacing, trailFront, rankSpacing);
    }

    private float WedgeBlend(string phase)
    {
        if (formationState.Key != WedgeKey) return 0f;
        if (phase == FormationState.Formed) return 1f;
        if (phase != FormationState.Forming && phase != FormationState.Unforming) return 0f;
        if (!FormationRules.TryGet(WedgeKey, out FormationRule rule)) return phase == FormationState.Forming ? 1f : 0f;
        float total = phase == FormationState.Forming ? rule.FormSeconds : rule.UnformSeconds;
        float remaining = total > 0f ? Mathf.Clamp01(formationState.SecondsLeftAt(ServerClock.UtcNow) / total) : 0f;
        return phase == FormationState.Forming ? 1f - remaining : remaining;
    }

    private void ComputeWallSeats()
    {
        List<TroopEntry> spears = new List<TroopEntry>();
        List<TroopEntry> leaders = new List<TroopEntry>();
        List<TroopEntry> support = new List<TroopEntry>();
        foreach (TroopEntry troop in troops)
        {
            if (troop.troopType == "spearmen") spears.Add(troop);
            else if (troop.troopType == "leader") leaders.Add(troop);
            else support.Add(troop);
        }
        if (spears.Count == 0)
        {
            foreach (TroopEntry troop in troops) troop.formationLocal = troop.seatLocal;
            return;
        }

        int ranks = spears.Count <= 4 ? 1 : Mathf.Max(1, wallRanks);
        int perRank = Mathf.Max(1, Mathf.CeilToInt(spears.Count / (float)ranks));
        int supportPerRank = Mathf.Max(troopsPerRank, perRank);
        int supportRows = Mathf.CeilToInt(support.Count / (float)supportPerRank);

        float depth = (ranks - 1) * wallRankSpacing;
        if (leaders.Count > 0) depth += wallSupportGap;
        if (supportRows > 0) depth += wallSupportGap + (supportRows - 1) * rankSpacing;
        float front = depth * 0.5f;

        PlaceRow(spears, perRank, wallFileSpacing, front, wallRankSpacing);
        float cursor = front - (ranks - 1) * wallRankSpacing - wallSupportGap;
        if (leaders.Count > 0)
        {
            PlaceRow(leaders, leaders.Count, fileSpacing, cursor, 0f);
            cursor -= wallSupportGap;
        }
        PlaceRow(support, supportPerRank, fileSpacing, cursor, rankSpacing);
    }

    private static void PlaceRow(List<TroopEntry> group, int perRank, float spacing, float frontZ, float depthStep)
    {
        for (int index = 0; index < group.Count; index++)
        {
            int rank = index / perRank;
            int file = index % perRank;
            int inThisRank = Mathf.Min(perRank, group.Count - rank * perRank);
            float x = (file - (inThisRank - 1) * 0.5f) * spacing;
            float z = frontZ - rank * depthStep;
            group[index].formationLocal = new Vector3(x, group[index].seatLocal.y, z);
        }
    }

    [Header("Projectiles")]
    [Tooltip("Spawn an arrow streak for every ranged swing.")]
    [SerializeField] private bool fireProjectiles = true;
    [Tooltip("Optional authored particle system; leave empty for the built-in dark streak with a smoke trail.")]
    [SerializeField] private ParticleSystem projectileVfxPrefab;
    [Tooltip("Seconds after the attack trigger before the arrow leaves the bow, to match the draw in the animation.")]
    [SerializeField] private float projectileReleaseDelay = 0.35f;
    [Tooltip("World units per second along the arc; flight time is distance over this.")]
    [SerializeField] private float projectileSpeed = 12f;
    [Tooltip("Height above the troop's feet the arrow leaves from.")]
    [SerializeField] private float projectileLaunchHeight = 1.2f;
    [Tooltip("Arrows land scattered inside this fraction of the enemy footprint.")]
    [Range(0f, 1f)]
    [SerializeField] private float projectileScatter = 0.7f;
    [SerializeField] private Color projectileColor = new Color(0.05f, 0.05f, 0.05f, 0.3f);
    [SerializeField] private float projectileLength = 0.35f;
    [SerializeField] private float projectileWidth = 0.03f;
    [Tooltip("How long the smoke trail lingers behind each arrow.")]
    [SerializeField] private float projectileSmokeSeconds = 0.25f;

    private ArrowVolleyVfx volley;
    [Range(0f, 1f)]
    [Tooltip("Share of troops that flinch when the march takes a hit.")]
    [SerializeField] private float hitReactShare = 0.4f;
    [Tooltip("Animator trigger fired on a troop model that is being removed because its headcount fell.")]
    [SerializeField] private string deathTriggerParam = "Die";
    [Tooltip("Seconds the death clip plays before the animated model is baked into a static corpse and dropped.")]
    [SerializeField] private float deathAnimationSeconds = 2.5f;
    [Tooltip("Leave blood pools under the fallen and spatter on hits.")]
    [SerializeField] private bool bloodDecals = true;

    private static readonly Dictionary<(RuntimeAnimatorController, string), bool> parameterPresence = new Dictionary<(RuntimeAnimatorController, string), bool>();

    private static bool HasParameter(Animator animator, string parameterName, AnimatorControllerParameterType type)
    {
        if (string.IsNullOrEmpty(parameterName)) return false;
        RuntimeAnimatorController controller = animator.runtimeAnimatorController;
        if (controller == null) return false;
        (RuntimeAnimatorController, string) key = (controller, parameterName);
        if (parameterPresence.TryGetValue(key, out bool hasParameter)) return hasParameter;
        hasParameter = false;
        foreach (AnimatorControllerParameter parameter in animator.parameters)
        {
            if (parameter.type == type && parameter.name == parameterName)
            {
                hasParameter = true;
                break;
            }
        }
        parameterPresence[key] = hasParameter;
        return hasParameter;
    }

    private bool inCombat;
    private bool externallyMoving;
    private Combatant combatant;

    public void SetMoving(bool moving)
    {
        externallyMoving = moving;
    }
    private Combatant cachedOpponent;
    private float nextOpponentCheck;
    private float footprintRadiusLocal;

    private const float ArriveDistance = 0.05f;
    private const float ResumeDistance = 0.25f;

    public Vector3 TroopWorldScale
    {
        get
        {
            Transform container = troopContainer != null ? troopContainer : transform;
            return container.lossyScale;
        }
    }

    public float FootprintRadius
    {
        get
        {
            Transform container = troopContainer != null ? troopContainer : transform;
            Vector3 scale = container.lossyScale;
            return footprintRadiusLocal * Mathf.Max(scale.x, scale.z);
        }
    }

    public void SetCombat(bool combat)
    {
        if (combat && !inCombat)
        {
            foreach (TroopEntry troop in troops)
                troop.nextAttackTime = Time.time + Random.Range(0f, attackIntervalSeconds);
        }
        inCombat = combat;
        if (!combat) cachedOpponent = null;
        foreach (TroopEntry troop in troops)
        {
            if (troop.animator != null && HasParameter(troop.animator, combatBoolParam, AnimatorControllerParameterType.Bool))
                troop.animator.SetBool(combatBoolParam, combat);
        }
    }

    private Combatant ResolveOpponent()
    {
        if (combatant == null) return null;
        bool stale = cachedOpponent == null || !cachedOpponent.isActiveAndEnabled;
        if (stale || Time.time >= nextOpponentCheck)
        {
            cachedOpponent = combatant.NearestOpponent();
            nextOpponentCheck = Time.time + opponentRefreshSeconds;
        }
        return cachedOpponent;
    }

    private void Swing(TroopEntry troop)
    {
        troop.nextAttackTime = Time.time + attackIntervalSeconds + Random.Range(0f, attackIntervalJitter);
        if (fireProjectiles && IsRanged(troop.troopType) && cachedOpponent != null)
            StartCoroutine(LooseArrow(troop, cachedOpponent, projectileReleaseDelay));
        if (troop.animator == null) return;
        if (HasParameter(troop.animator, variantIntParam, AnimatorControllerParameterType.Int))
            troop.animator.SetInteger(variantIntParam, Random.Range(0, 2));
        if (HasParameter(troop.animator, attackTriggerParam, AnimatorControllerParameterType.Trigger))
            troop.animator.SetTrigger(attackTriggerParam);
    }

    private IEnumerator LooseArrow(TroopEntry troop, Combatant target, float delay)
    {
        if (delay > 0f) yield return new WaitForSeconds(delay);
        if (!inCombat || troop.transform == null || target == null || !target.isActiveAndEnabled) yield break;
        if (!visualKeys.ContainsKey(troop.transform.gameObject)) yield break;
        if (volley == null)
            volley = ArrowVolleyVfx.Create(transform, projectileVfxPrefab, projectileColor, projectileLength, projectileWidth, projectileSmokeSeconds);

        Vector3 from = troop.position + Vector3.up * projectileLaunchHeight;
        Vector2 scatter = Random.insideUnitCircle * target.EngagementRadius * projectileScatter;
        Vector3 to = target.transform.position + new Vector3(scatter.x, 0f, scatter.y);
        to.y = GroundWorldY() + 0.15f;
        float flightSeconds = Vector3.Distance(from, to) / Mathf.Max(projectileSpeed, 0.1f);
        volley.Fire(from, to, flightSeconds);
    }

    private static bool IsRanged(string troopType) => troopType == "archer" || troopType == "siege";

    public void PlayHit()
    {
        foreach (TroopEntry troop in troops)
        {
            if (troop.animator == null || Random.value > hitReactShare) continue;
            if (HasParameter(troop.animator, hitTriggerParam, AnimatorControllerParameterType.Trigger))
                troop.animator.SetTrigger(hitTriggerParam);
            if (bloodDecals && troop.transform != null)
                BattlefieldDecals.Ensure().Spatter(troop.position + new Vector3(Random.Range(-0.25f, 0.25f), 0f, Random.Range(-0.25f, 0.25f)));
        }
    }
    [Tooltip("Procedural bob height for troops WITHOUT an Animator. 0 disables.")]
    [SerializeField] private float bobHeight = 0.05f;
    [Tooltip("Bob cycles per second while walking.")]
    [SerializeField] private float bobFrequency = 6f;
    [Tooltip("Procedural roll sway in degrees for troops without an Animator. 0 disables.")]
    [SerializeField] private float swayAngle = 4f;

    private static readonly string[] TYPE_FORMATION_ORDER =
        { "infantry", "spearmen", "cavalry", "archer", "siege" };

    private MarchPathIndicator indicator;
    private TroopVisualCatalog visualCatalog;
    private readonly List<TroopEntry> troops = new();
    private readonly List<GameObject> spawnedVisuals = new();
    private readonly Dictionary<GameObject, string> visualKeys = new();
    private readonly Dictionary<GameObject, GameObject> visualPrefabs = new();
    private int peakHealthy;
    private int bodiesDropped;

    private static int CountHealthy(MarchTroopRow[] rows)
    {
        if (rows == null) return 0;
        int healthy = 0;
        foreach (MarchTroopRow row in rows)
            if (row != null && row.count > 0) healthy += row.count;
        return healthy;
    }
    private readonly Dictionary<Transform, string> pendingTypes = new();
    private readonly Dictionary<Transform, float> pendingRanges = new();
    private float tileWorldSize;
    private bool formationHasMelee;

    private float TileWorldSize()
    {
        if (tileWorldSize > 0f) return tileWorldSize;
        WorldMapManager map = WorldMapManager.Instance;
        if (map == null) return 1f;
        tileWorldSize = Vector3.Distance(map.CoordToWorldPos(0f, 0f), map.CoordToWorldPos(1f, 0f));
        return tileWorldSize > 0f ? tileWorldSize : 1f;
    }

    private static float FlatDistance(Vector3 first, Vector3 second)
    {
        first.y = 0f;
        second.y = 0f;
        return Vector3.Distance(first, second);
    }
    private Quaternion formationRotation;
    private bool hasFormationRotation;

    private class TroopEntry
    {
        public Transform transform;
        public Animator animator;
        public Vector3 seatLocal;
        public int rank;
        public float phase;
        public string troopType;
        public float attackRange;
        public Vector3 formationLocal;
        public Vector3 position;
        public bool walking;
        public float speedScale;
        public float nextAttackTime;
    }

    private void Awake()
    {
        indicator = GetComponentInParent<MarchPathIndicator>();
        combatant = GetComponentInParent<Combatant>();
        SeatTroops(CollectContainerChildren());
    }

    public void SetCatalog(TroopVisualCatalog catalog)
    {
        visualCatalog = catalog;
    }

    private bool hasCommander;
    private bool hasLieutenant;
    private int seatedLeaderCount;

    public void SetLeaders(bool commander, bool lieutenant)
    {
        hasCommander = commander;
        hasLieutenant = lieutenant;
    }

    private static string LeaderFaction(MarchTroopRow[] rows)
    {
        if (rows == null) return "";
        string fallback = "";
        foreach (MarchTroopRow row in rows)
        {
            if (row == null || string.IsNullOrEmpty(row.faction)) continue;
            if (row.count > 0) return row.faction;
            if (fallback.Length == 0) fallback = row.faction;
        }
        return fallback;
    }

    private struct TroopMemory
    {
        public Vector3 position;
        public Quaternion rotation;
        public bool walking;
        public float nextAttackTime;
    }

    private readonly HashSet<Transform> primedAnimators = new();

    private Dictionary<Transform, TroopMemory> RememberTroops()
    {
        Dictionary<Transform, TroopMemory> memory = new Dictionary<Transform, TroopMemory>();
        foreach (TroopEntry troop in troops)
        {
            if (troop.transform == null) continue;
            memory[troop.transform] = new TroopMemory
            {
                position = troop.position,
                rotation = troop.transform.rotation,
                walking = troop.walking,
                nextAttackTime = troop.nextAttackTime,
            };
        }
        return memory;
    }

    private void RestoreTroops(Dictionary<Transform, TroopMemory> memory)
    {
        foreach (TroopEntry troop in troops)
        {
            if (troop.transform == null || !memory.TryGetValue(troop.transform, out TroopMemory remembered)) continue;
            troop.position = remembered.position;
            troop.walking = remembered.walking;
            troop.nextAttackTime = remembered.nextAttackTime;
            troop.transform.position = remembered.position;
            troop.transform.rotation = remembered.rotation;
        }
    }

    private void KillVisual(GameObject visual)
    {
        spawnedVisuals.Remove(visual);
        visualKeys.TryGetValue(visual, out string killedKey);
        visualKeys.Remove(visual);
        visualPrefabs.TryGetValue(visual, out GameObject prefab);
        visualPrefabs.Remove(visual);
        if (killedKey != "leader") bodiesDropped++;
        pendingTypes.Remove(visual.transform);
        pendingRanges.Remove(visual.transform);
        primedAnimators.Remove(visual.transform);
        Animator animator = visual.GetComponentInChildren<Animator>();
        visual.transform.SetParent(null, true);
        if (bloodDecals) BattlefieldDecals.Ensure().Pool(visual.transform.position);
        if (animator != null && HasParameter(animator, deathTriggerParam, AnimatorControllerParameterType.Trigger))
        {
            if (HasParameter(animator, marchingBoolParam, AnimatorControllerParameterType.Bool))
                animator.SetBool(marchingBoolParam, false);
            if (HasParameter(animator, hitTriggerParam, AnimatorControllerParameterType.Trigger))
                animator.ResetTrigger(hitTriggerParam);
            if (HasParameter(animator, attackTriggerParam, AnimatorControllerParameterType.Trigger))
                animator.ResetTrigger(attackTriggerParam);
            animator.SetTrigger(deathTriggerParam);
            CorpseField.Ensure().Retire(visual, prefab, deathAnimationSeconds);
        }
        else
        {
            if (prefab != null)
                CorpseField.Ensure().Drop(prefab, visual.transform.position, visual.transform.rotation, visual.transform.lossyScale);
            Destroy(visual);
        }
    }

    private GameObject SpawnVisual(GameObject prefab, Transform container, string key, string troopType, float attackRange, bool leader)
    {
        GameObject visual = Instantiate(prefab, container);
        if (leader) visual.transform.localScale *= leaderScale;
        spawnedVisuals.Add(visual);
        visualKeys[visual] = key;
        visualPrefabs[visual] = prefab;
        pendingTypes[visual.transform] = troopType;
        pendingRanges[visual.transform] = attackRange;
        return visual;
    }

    public void SetComposition(MarchTroopRow[] rows)
    {
        var container = troopContainer != null ? troopContainer : transform;
        var seats = new List<Transform>();
        seatedLeaderCount = 0;
        Dictionary<Transform, TroopMemory> memory = RememberTroops();
        Dictionary<string, float> rangeByType = new Dictionary<string, float>();
        formationHasMelee = false;
        if (rows != null)
        {
            foreach (MarchTroopRow row in rows)
            {
                if (row == null || string.IsNullOrEmpty(row.type)) continue;
                rangeByType.TryGetValue(row.type, out float known);
                rangeByType[row.type] = Mathf.Max(known, row.attackRange);
                if (row.count > 0 && !IsRanged(row.type)) formationHasMelee = true;
            }
        }

        int healthy = CountHealthy(rows);
        if (healthy > peakHealthy) peakHealthy = healthy;
        int fullModels = Mathf.Clamp(Mathf.CeilToInt(Mathf.Sqrt(peakHealthy) / Mathf.Max(0.01f, troopsSqrtPerModel)), 1, maxTroopModels);
        int modelBudget = peakHealthy > 0
            ? Mathf.Clamp(Mathf.CeilToInt(fullModels * (healthy / (float)peakHealthy)), 1, fullModels)
            : 1;

        if (visualCatalog == null)
        {
            Debug.LogWarning("[FormationController] No TroopVisualCatalog set — wire one into WorldMapManager");
            foreach (GameObject visual in new List<GameObject>(spawnedVisuals)) KillVisual(visual);
            SeatTroops(seats);
            return;
        }

        Dictionary<string, List<GameObject>> currentByKey = new Dictionary<string, List<GameObject>>();
        foreach (GameObject visual in spawnedVisuals)
        {
            if (visual == null || !visualKeys.TryGetValue(visual, out string key)) continue;
            if (!currentByKey.TryGetValue(key, out List<GameObject> list)) currentByKey[key] = list = new List<GameObject>();
            list.Add(visual);
        }

        List<(string key, int count, GameObject prefab, string troopType, float attackRange, bool leader)> desired = new();
        int leaderCount = (hasCommander ? 1 : 0) + (hasLieutenant ? 1 : 0);
        GameObject leaderPrefab = leaderCount > 0 ? visualCatalog.FindLeaderPrefab(LeaderFaction(rows)) : null;
        if (leaderPrefab != null) desired.Add(("leader", leaderCount, leaderPrefab, "leader", 1f, true));

        foreach (var (group, visualCount) in AllocateVisualCounts(rows, modelBudget))
        {
            var prefab = visualCatalog.FindPrefab(group.troopType, group.faction, group.tier);
            if (prefab == null)
            {
                Debug.LogWarning($"[FormationController] No visual prefab for troop '{group.troopType}' (faction={group.faction}, tier={group.tier})");
                continue;
            }
            float attackRange = rangeByType.TryGetValue(group.troopType, out float range) && range > 0f ? range : 1f;
            desired.Add(($"{group.troopType}|{group.faction}|{group.tier}", visualCount, prefab, group.troopType, attackRange, false));
        }

        HashSet<string> desiredKeys = new HashSet<string>();
        foreach (var entry in desired) desiredKeys.Add(entry.key);
        foreach (var pair in currentByKey)
        {
            int keep = 0;
            foreach (var entry in desired) if (entry.key == pair.Key) keep = entry.count;
            for (int index = pair.Value.Count - 1; index >= keep; index--) KillVisual(pair.Value[index]);
            if (keep < pair.Value.Count) pair.Value.RemoveRange(keep, pair.Value.Count - keep);
        }

        foreach (var entry in desired)
        {
            currentByKey.TryGetValue(entry.key, out List<GameObject> existing);
            int have = existing != null ? existing.Count : 0;
            if (existing != null) foreach (GameObject visual in existing) seats.Add(visual.transform);
            for (int index = have; index < entry.count; index++)
                seats.Add(SpawnVisual(entry.prefab, container, entry.key, entry.troopType, entry.attackRange, entry.leader).transform);
            if (entry.leader) seatedLeaderCount = entry.count;
        }

        SeatTroops(seats);
        RestoreTroops(memory);
        DropOwedBodies(rows, container);
    }

    private void DropOwedBodies(MarchTroopRow[] rows, Transform container)
    {
        if (peakHealthy <= 0 || rows == null || visualCatalog == null) return;
        int dead = Mathf.Max(0, peakHealthy - CountHealthy(rows));
        float bodyBudget = Mathf.Clamp(Mathf.Sqrt(peakHealthy) * bodiesPerSqrtTroops, 1f, maxBodiesPerMarch);
        float quantum = Mathf.Max(1f, peakHealthy / bodyBudget);
        int owed = Mathf.FloorToInt(dead / quantum) - bodiesDropped;
        if (owed <= 0) return;

        List<GameObject> prefabs = new List<GameObject>();
        foreach (MarchTroopRow row in rows)
        {
            if (row == null) continue;
            GameObject prefab = visualCatalog.FindPrefab(row.type, row.faction, row.tier);
            if (prefab != null) prefabs.Add(prefab);
        }
        if (prefabs.Count == 0) return;

        float radius = Mathf.Max(0.5f, FootprintRadius);
        float groundY = GroundWorldY();
        CorpseField field = CorpseField.Ensure();
        for (int index = 0; index < owed; index++)
        {
            GameObject prefab = prefabs[Random.Range(0, prefabs.Count)];
            Vector2 offset = Random.insideUnitCircle * radius;
            Vector3 position = new Vector3(container.position.x + offset.x, groundY, container.position.z + offset.y);
            Quaternion rotation = Quaternion.Euler(0f, Random.Range(0f, 360f), 0f);
            field.Drop(prefab, position, rotation, Vector3.Scale(container.lossyScale, prefab.transform.localScale));
            if (bloodDecals) BattlefieldDecals.Ensure().Pool(position);
            bodiesDropped++;
        }
    }

    public void RebuildFormation()
    {
        var seats = new List<Transform>();
        foreach (var troop in troops)
            if (troop.transform != null) seats.Add(troop.transform);
        if (seats.Count == 0) seats = CollectContainerChildren();
        SeatTroops(seats);
    }

    private readonly struct VisualGroup : System.IEquatable<VisualGroup>
    {
        public readonly string troopType;
        public readonly string faction;
        public readonly int tier;

        public VisualGroup(string troopType, string faction, int tier)
        {
            this.troopType = troopType ?? "";
            this.faction = faction ?? "";
            this.tier = tier;
        }

        public bool Equals(VisualGroup other) =>
            troopType == other.troopType && faction == other.faction && tier == other.tier;
        public override bool Equals(object obj) => obj is VisualGroup other && Equals(other);
        public override int GetHashCode() =>
            (troopType, faction, tier).GetHashCode();
    }

    private List<(VisualGroup group, int visuals)> AllocateVisualCounts(MarchTroopRow[] rows, int modelBudget)
    {
        var result = new List<(VisualGroup, int)>();
        if (rows == null) return result;

        var healthyByGroup = new Dictionary<VisualGroup, int>();
        int totalHealthy = 0;
        foreach (var row in rows)
        {
            if (row == null || row.count <= 0) continue;
            var group = new VisualGroup(row.type, row.faction, row.tier);
            healthyByGroup.TryGetValue(group, out int current);
            healthyByGroup[group] = current + row.count;
            totalHealthy += row.count;
        }
        if (totalHealthy == 0) return result;

        var orderedGroups = new List<VisualGroup>(healthyByGroup.Keys);
        orderedGroups.Sort((a, b) =>
        {
            int rankA = TypeFormationRank(a.troopType);
            int rankB = TypeFormationRank(b.troopType);
            if (rankA != rankB) return rankA.CompareTo(rankB);
            if (a.tier != b.tier) return b.tier.CompareTo(a.tier);
            return string.CompareOrdinal(a.faction, b.faction);
        });

        int budget = Mathf.Max(modelBudget, orderedGroups.Count);
        int extraSlots = budget - orderedGroups.Count;

        var extraByGroup = new Dictionary<VisualGroup, int>();
        var remainders = new List<(VisualGroup group, float remainder)>();
        int extraUsed = 0;
        foreach (var group in orderedGroups)
        {
            float ideal = extraSlots * (healthyByGroup[group] / (float)totalHealthy);
            int whole = Mathf.FloorToInt(ideal);
            extraByGroup[group] = whole;
            extraUsed += whole;
            remainders.Add((group, ideal - whole));
        }

        remainders.Sort((a, b) => b.remainder.CompareTo(a.remainder));
        for (int i = 0; i < extraSlots - extraUsed && i < remainders.Count; i++)
            extraByGroup[remainders[i].group]++;

        foreach (var group in orderedGroups)
            result.Add((group, 1 + extraByGroup[group]));
        return result;
    }

    private static int TypeFormationRank(string troopType)
    {
        for (int i = 0; i < TYPE_FORMATION_ORDER.Length; i++)
            if (TYPE_FORMATION_ORDER[i] == troopType) return i;
        return TYPE_FORMATION_ORDER.Length;
    }

    private List<Transform> CollectContainerChildren()
    {
        var container = troopContainer != null ? troopContainer : transform;
        var children = new List<Transform>();
        for (int i = 0; i < container.childCount; i++)
            children.Add(container.GetChild(i));
        return children;
    }

    private static float GroundWorldY()
    {
        var map = WorldMapManager.Instance;
        return map != null ? map.GroundY : 0f;
    }

    private static float GroundLocalY(Transform container)
    {
        Vector3 groundPoint = new Vector3(container.position.x, GroundWorldY(), container.position.z);
        return container.InverseTransformPoint(groundPoint).y;
    }

    private float MeasureFootLift(Transform visual, float groundWorldY)
    {
        if (!alignFeetToGround) return 0f;

        float lowestY = float.MaxValue;
        foreach (Renderer renderer in visual.GetComponentsInChildren<Renderer>())
            lowestY = Mathf.Min(lowestY, renderer.bounds.min.y);

        return lowestY < float.MaxValue ? groundWorldY - lowestY : 0f;
    }

    private void SeatTroops(List<Transform> seatTransforms)
    {
        troops.Clear();

        var container = troopContainer != null ? troopContainer : transform;
        hasFormationRotation = false;

        int count = seatTransforms.Count;
        if (count == 0) return;

        int leaders = Mathf.Clamp(seatedLeaderCount, 0, count);
        int leaderRanks = leaders > 0 ? 1 : 0;
        int troopCount = count - leaders;
        int ranks = leaderRanks + Mathf.CeilToInt(troopCount / (float)troopsPerRank);
        float groundWorldY = GroundWorldY();
        float groundLocalY = GroundLocalY(container);
        float halfDepth = (ranks - 1) * 0.5f * rankSpacing;
        float halfWidth = (Mathf.Min(troopsPerRank, Mathf.Max(troopCount, leaders)) - 1) * 0.5f * fileSpacing;
        footprintRadiusLocal = Mathf.Max(halfDepth, halfWidth) + 0.4f;

        for (int index = 0; index < count; index++)
        {
            var child = seatTransforms[index];

            int rank;
            int file;
            int troopsInThisRank;
            if (index < leaders)
            {
                rank = 0;
                file = index;
                troopsInThisRank = leaders;
            }
            else
            {
                int troopIndex = index - leaders;
                rank = leaderRanks + troopIndex / troopsPerRank;
                file = troopIndex % troopsPerRank;
                troopsInThisRank = rank == ranks - 1
                    ? troopCount - (rank - leaderRanks) * troopsPerRank
                    : troopsPerRank;
            }

            float x = (file - (troopsInThisRank - 1) * 0.5f) * fileSpacing;

            float z = -(rank - (ranks - 1) * 0.5f) * rankSpacing;

            var jitterSource = new System.Random(index * 7919);
            float jx = ((float)jitterSource.NextDouble() * 2f - 1f) * formationJitter;
            float jz = ((float)jitterSource.NextDouble() * 2f - 1f) * formationJitter;

            pendingTypes.TryGetValue(child, out string troopType);
            pendingRanges.TryGetValue(child, out float attackRange);
            var entry = new TroopEntry
            {
                transform = child,
                animator = child.GetComponentInChildren<Animator>(),
                rank = rank,
                phase = (float)jitterSource.NextDouble() * Mathf.PI * 2f,
                troopType = troopType ?? "",
                attackRange = attackRange > 0f ? attackRange : 1f,
                speedScale = 1f + ((float)jitterSource.NextDouble() * 2f - 1f) * chargeSpeedJitter,
                nextAttackTime = Time.time + (float)jitterSource.NextDouble() * attackIntervalSeconds,
            };
            if (primedAnimators.Add(child)) PrimeAnimator(entry.animator, jitterSource);

            child.rotation = container.rotation;
            child.position = container.TransformPoint(new Vector3(x + jx, groundLocalY, z + jz));

            float lift = MeasureFootLift(child, groundWorldY) + footOffset;
            float liftLocal = container.InverseTransformVector(Vector3.up * lift).y;

            entry.seatLocal = new Vector3(x + jx, groundLocalY + liftLocal, z + jz);
            child.position = container.TransformPoint(entry.seatLocal);
            entry.position = child.position;
            troops.Add(entry);
        }
        ComputeFormationSeats();
    }

    private void PrimeAnimator(Animator animator, System.Random source)
    {
        if (animator == null) return;
        if (HasParameter(animator, combatBoolParam, AnimatorControllerParameterType.Bool))
            animator.SetBool(combatBoolParam, inCombat);
        animator.Update((float)source.NextDouble() * 2f);
    }

    private void LateUpdate()
    {
        if (troops.Count == 0) return;

        var container = troopContainer != null ? troopContainer : transform;
        float deltaTime = Time.deltaTime;

        if (!hasFormationRotation)
        {
            formationRotation = container.rotation;
            hasFormationRotation = true;
        }
        formationRotation = Quaternion.RotateTowards(
            formationRotation, container.rotation, turnSpeed * deltaTime);

        bool unitMoving = externallyMoving || (indicator != null && indicator.IsMoving);
        Vector3 containerScale = container.lossyScale;

        string formationPhase = formationState.PhaseAt(ServerClock.UtcNow);
        if (formationPhase != lastFormationPhase)
        {
            lastFormationPhase = formationPhase;
            foreach (TroopEntry troop in troops) troop.walking = true;
        }
        bool wallUp = formationState.Key == "spear_wall"
            && (formationPhase == FormationState.Forming || formationPhase == FormationState.Formed);
        bool braced = wallUp && !unitMoving;
        float wedgeBlend = WedgeBlend(formationPhase);
        bool spearsLowered = braced && formationPhase == FormationState.Formed;
        bool breakingRanks = formationPhase == FormationState.Unforming && !unitMoving;
        Combatant opponent = inCombat && !unitMoving ? ResolveOpponent() : null;
        bool charging = opponent != null && !braced && !breakingRanks;
        Vector3 enemyCenter = Vector3.zero;
        Vector3 approach = Vector3.forward;
        float enemyEdge = 0f;
        if (opponent != null)
        {
            enemyCenter = opponent.transform.position;
            Vector3 toEnemy = enemyCenter - container.position;
            toEnemy.y = 0f;
            approach = toEnemy.sqrMagnitude > 0.0001f ? toEnemy.normalized : formationRotation * Vector3.forward;
            enemyEdge = opponent.EngagementRadius;
        }

        if (braced)
        {
            Quaternion lockedFacing = FacingRotation(formationState.FacingRadians, formationRotation);
            if (!hasBraceRotation)
            {
                braceRotation = formationRotation;
                hasBraceRotation = true;
            }
            braceRotation = Quaternion.RotateTowards(braceRotation, lockedFacing, braceTurnSpeed * deltaTime);
        }
        else
        {
            hasBraceRotation = false;
        }

        int contactPerRow = Mathf.CeilToInt(troops.Count / (float)Mathf.Max(1, contactRows));

        for (int troopIndex = 0; troopIndex < troops.Count; troopIndex++)
        {
            TroopEntry troop = troops[troopIndex];
            if (troop.transform == null) continue;

            Vector3 worldSeat = container.position
                + formationRotation * Vector3.Scale(troop.seatLocal, containerScale);

            Vector3 target = worldSeat;
            if (braced)
            {
                target = container.position + braceRotation * Vector3.Scale(troop.formationLocal, containerScale);
            }
            else if (wedgeBlend > 0f && !charging)
            {
                Vector3 wedgeSeat = Vector3.Lerp(troop.seatLocal, troop.formationLocal, wedgeBlend);
                target = container.position + formationRotation * Vector3.Scale(wedgeSeat, containerScale);
            }
            else if (charging)
            {
                float rangeWorld = IsRanged(troop.troopType)
                    ? troop.attackRange * TileWorldSize() * rangedRangeFraction
                    : 0f;
                float seatEdge = FlatDistance(worldSeat, enemyCenter) - enemyEdge;
                bool leaderStaysBack = troop.troopType == "leader" && !formationHasMelee;
                bool alreadyInRange = rangeWorld > 0f && seatEdge <= rangeWorld;
                if (!leaderStaysBack && !alreadyInRange)
                {
                    int contactRow = troopIndex / contactPerRow;
                    int rowCount = Mathf.Min(contactPerRow, troops.Count - contactRow * contactPerRow);
                    float fileOffset = troopIndex % contactPerRow - (rowCount - 1) * 0.5f;
                    float radius = enemyEdge + strikeGap + contactRow * contactRankSpacing * containerScale.z;
                    if (rangeWorld > 0f) radius = Mathf.Max(radius, enemyEdge + rangeWorld);
                    float arcDegrees = fileOffset * contactFileSpacing * containerScale.x / Mathf.Max(radius, 0.01f) * Mathf.Rad2Deg;
                    arcDegrees = Mathf.Clamp(arcDegrees, -maxWrapDegrees, maxWrapDegrees);
                    Vector3 outward = Quaternion.AngleAxis(arcDegrees, Vector3.up) * -approach;
                    target = enemyCenter + outward * radius;
                    target.y = worldSeat.y;
                }
            }

            if (unitMoving && !charging)
            {
                troop.position = target;
                troop.walking = false;
            }
            else
            {
                float remaining = Vector3.Distance(troop.position, target);
                if (!troop.walking && remaining > ResumeDistance) troop.walking = true;
                if (troop.walking)
                {
                    troop.position = Vector3.MoveTowards(troop.position, target, chargeSpeed * troop.speedScale * deltaTime);
                    if (Vector3.Distance(troop.position, target) <= ArriveDistance)
                    {
                        troop.walking = false;
                        troop.nextAttackTime = Time.time + Random.Range(0.05f, 0.4f);
                    }
                }
            }
            bool legsMoving = unitMoving || troop.walking;

            Quaternion desiredFacing = braced ? braceRotation : formationRotation;
            Vector3 lookDirection = troop.walking ? target - troop.position : (charging ? enemyCenter - troop.position : Vector3.zero);
            lookDirection.y = 0f;
            if (lookDirection.sqrMagnitude > 0.0001f) desiredFacing = Quaternion.LookRotation(lookDirection);

            float responsiveness = 1f / (1f + troop.rank * rankFollowLag);
            Quaternion facing = Quaternion.RotateTowards(
                troop.transform.rotation,
                desiredFacing,
                turnSpeed * responsiveness * deltaTime);

            bool withinReach = !braced
                || IsRanged(troop.troopType)
                || (opponent != null && FlatDistance(troop.position, enemyCenter) - enemyEdge <= wallStrikeReach * Mathf.Max(containerScale.x, containerScale.z));
            if (inCombat && withinReach && !troop.walking && !unitMoving && Time.time >= troop.nextAttackTime) Swing(troop);

            if (troop.animator != null)
            {
                if (HasParameter(troop.animator, marchingBoolParam, AnimatorControllerParameterType.Bool))
                    troop.animator.SetBool(marchingBoolParam, legsMoving);
                if (troop.troopType == "spearmen" && HasParameter(troop.animator, combatBoolParam, AnimatorControllerParameterType.Bool))
                    troop.animator.SetBool(combatBoolParam, inCombat || (spearsLowered && !troop.walking));
                troop.transform.position = troop.position;
                troop.transform.rotation = facing;
                continue;
            }

            float cycle = Time.time * bobFrequency * Mathf.PI * 2f + troop.phase;
            Vector3 renderPosition = troop.position;
            Quaternion sway = Quaternion.identity;
            if (legsMoving)
            {
                if (bobHeight > 0f)
                    renderPosition += Vector3.up * (Mathf.Abs(Mathf.Sin(cycle)) * bobHeight);
                if (swayAngle > 0f)
                    sway = Quaternion.Euler(0f, 0f, Mathf.Sin(cycle) * swayAngle);
            }

            troop.transform.position = renderPosition;
            troop.transform.rotation = facing * sway;
        }
    }
}
