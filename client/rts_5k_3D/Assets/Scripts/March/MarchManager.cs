using UnityEngine;
using System;
using System.Collections.Generic;
using System.Threading.Tasks;

public class MarchManager : MonoBehaviour
{
    public static MarchManager Instance { get; private set; }

    [Header("References")]
    [SerializeField] private Transform marchLayer;
    [SerializeField] private GameObject marchMarkerPrefab;
    [Tooltip("Project-wide troop type/faction/tier → prefab table. Handed to every spawned march so troop art is authored in one asset.")]
    [SerializeField] private TroopVisualCatalog troopVisualCatalog;
    public TroopVisualCatalog TroopVisualCatalog => troopVisualCatalog;

    public Vector3 TroopVisualScale
    {
        get
        {
            FormationController formation = marchMarkerPrefab != null ? marchMarkerPrefab.GetComponentInChildren<FormationController>(true) : null;
            return formation != null ? formation.TroopWorldScale : Vector3.one;
        }
    }

    private Dictionary<string, MarchMarker> spawnedMarches = new();
    private readonly Dictionary<string, MarchData> ownMarches = new();

    public event Action OwnMarchesChanged;
    public IReadOnlyCollection<MarchData> OwnMarches => ownMarches.Values;

    public bool TryGetOwnMarch(string marchId, out MarchData march)
    {
        march = null;
        return !string.IsNullOrEmpty(marchId) && ownMarches.TryGetValue(marchId, out march) && march != null;
    }

    private void TrackOwnMarch(MarchData march)
    {
        if (march == null || AuthManager.Instance == null) return;
        if (march.attackerKingdomId != AuthManager.Instance.KingdomId) return;
        if (march.status == "arrived")
        {
            ForgetOwnMarch(march.id);
            return;
        }
        ownMarches[march.id] = march;
        OwnMarchesChanged?.Invoke();
    }

    private void ForgetOwnMarch(string marchId)
    {
        if (ownMarches.Remove(marchId)) OwnMarchesChanged?.Invoke();
    }

    private void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
    }

    private void Start()
    {
        MarchRosterHud.EnsureExists();
        NodeActionButton.EnsureExists();
    }

    public void SpawnMarchMarker(MarchData march)
    {
        TrackOwnMarch(march);
        if (spawnedMarches.ContainsKey(march.id)) return;
        if (march.status == "arrived" || IsInsideWorldObject(march.status)) return;
        if (marchMarkerPrefab == null) return;
        Debug.Log($"[MarchManager] Spawning march marker for {march.id}");

        var spawnPos = WorldMapManager.Instance.CoordToWorldPos(march.startX, march.startY);
        var go = Instantiate(marchMarkerPrefab, spawnPos, Quaternion.identity, marchLayer);

        var marker = go.GetComponent<MarchMarker>();
        if (marker == null) marker = go.AddComponent<MarchMarker>();

        bool isOwn = march.attackerKingdomId == AuthManager.Instance.KingdomId;
        Debug.Log($"[MarchManager] Initializing march marker for {march.attackerKingdomId} and KingdomId: {AuthManager.Instance.KingdomId}");
        marker.Init(march, isOwn, troopVisualCatalog);

        if (isOwn && go.GetComponent<MarchMoveGestureHandler>() == null)
            go.AddComponent<MarchMoveGestureHandler>();

        spawnedMarches[march.id] = marker;
    }

    private static bool IsInsideWorldObject(string status) => status == "gathering" || status == "garrisoned";

    public void UpdateMarchMarker(string marchId, string status, string returnsAt = null)
    {
        if (ownMarches.TryGetValue(marchId, out MarchData own))
        {
            if (status == "arrived")
            {
                ForgetOwnMarch(marchId);
            }
            else
            {
                own.status = status;
                if (returnsAt != null) own.returnsAt = returnsAt;
                OwnMarchesChanged?.Invoke();
            }
        }

        if (IsInsideWorldObject(status))
        {
            DespawnMarker(marchId);
            return;
        }

        if (!spawnedMarches.TryGetValue(marchId, out var marker)) return;
        Debug.Log($"[MarchManager] March {marchId} now {status}");
        marker?.UpdateStatus(status, returnsAt);
    }

    public void MoveMarchMarker(MarchData march)
    {
        if (march == null) return;
        TrackOwnMarch(march);
        if (IsInsideWorldObject(march.status))
        {
            DespawnMarker(march.id);
            return;
        }
        if (!spawnedMarches.TryGetValue(march.id, out var marker))
        {
            SpawnMarchMarker(march);
            return;
        }
        if (marker == null) return;
        Debug.Log($"[MarchManager] March {march.id} redirected");
        marker.BeginMove(march);
    }

    public void ReaimMarchMarker(MarchReaimedMessage msg)
    {
        if (msg == null) return;
        if (!spawnedMarches.TryGetValue(msg.marchId, out MarchMarker marker)) return;
        marker?.Reaim(msg);
    }

    public void RetimeMarchMarker(MarchRetimedMessage msg)
    {
        if (msg == null) return;
        if (!spawnedMarches.TryGetValue(msg.marchId, out MarchMarker marker)) return;
        marker?.Retime(msg);
    }

    public bool TryGetMarch(string marchId, out MarchMarker marker)
    {
        return spawnedMarches.TryGetValue(marchId, out marker) && marker != null;
    }

    public void RemoveMarchMarker(string marchId)
    {
        ForgetOwnMarch(marchId);
        DespawnMarker(marchId);
    }

    private void DespawnMarker(string marchId)
    {
        if (!spawnedMarches.TryGetValue(marchId, out var marker)) return;
        if (marker != null)  {
            marker.GetComponent<Combatant>().Unregister();
            Destroy(marker.gameObject);
            spawnedMarches.Remove(marchId);
        }
    }

    public void UpdateMarchFormation(MarchFormationChangedMessage message)
    {
        if (message == null || !spawnedMarches.TryGetValue(message.marchId, out var marker)) return;
        marker?.SetFormationState(message.formation, message.formationPhase, message.formationPhaseEndsAt, message.formationFacing);
    }

    public void UpdateMarchTroops(string marchId, MarchTroopRow[] troops)
    {
        if (!spawnedMarches.TryGetValue(marchId, out var marker)) return;
        marker?.UpdateTroops(troops);
    }


    public async Task<bool> HandleMarchConfirmed(
        Vector3 destination,
        MarchGestureHandler.DropTarget drop,
        Dictionary<string, int> troops,
        string commanderId,
        string lieutenantId = null)
    {
        Debug.Log(
            $"[MarchManager] Sending march to {destination} " +
            $"(kingdom={drop.KingdomId ?? "-"}, npc={drop.NpcId ?? "-"}, march={drop.MarchId ?? "-"}, " +
            $"commander={commanderId ?? "-"}, lieutenant={lieutenantId ?? "-"})");

        var serverCoords = WorldMapManager.Instance.WorldPosToCoordFloat(destination);

        try
        {
            var result = await ApiClient.Instance.Post<MarchSentResponse>("/marches/send", new
            {
                endX = serverCoords.x,
                endY = serverCoords.y,
                targetKingdomId = drop.KingdomId,
                targetNpcId = drop.NpcId,
                targetMarchId = drop.MarchId,
                targetNodeId = drop.NodeId,
                targetAllianceBuildingId = drop.AllianceBuildingId,
                commanderId = commanderId,
                lieutenantId = lieutenantId,
                troops = troops,
            });

            Debug.Log($"[MarchManager] March sent! Arrives in {result.travelSeconds}s");
            return true;
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[MarchManager] March failed: {e.Message}");
            return false;
        }
    }
}
