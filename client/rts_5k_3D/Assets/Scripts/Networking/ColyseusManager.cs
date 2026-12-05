using UnityEngine;
using System.Threading.Tasks;
using Colyseus;
using System.Collections.Generic;
using Colyseus.Schema;
using Newtonsoft.Json;
using Cysharp.Threading.Tasks;

public class ColyseusManager : MonoBehaviour, ILoadable
{
    public static ColyseusManager Instance { get; private set; }

    [Header("Settings")]
    [SerializeField] private string serverUrl = "ws://localhost:3000";

    private Colyseus.Client client;
    private Colyseus.Room<WorldRoomState> room;
    private bool isDestroyed = false;

    public bool IsConnected => room != null;

    public int LastPingMs { get; private set; }
    public event System.Action<int> OnPing;
    private long pingSentAt;

    private void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
        DontDestroyOnLoad(gameObject);
    }

    public string LoadLabel => "Connecting to server";
    public float LoadWeight => 3f;

    public async UniTask LoadAsync(System.IProgress<float> progress)
    {
        await Connect();
        progress?.Report(1f);
    }

    public async Task Connect()
    {
        await AuthManager.WhenSessionReady();
        while (!isDestroyed)
        {
            try
            {
                client = new Colyseus.Client(serverUrl);
                client.Auth.Token = AuthManager.Instance.Token;

                Debug.Log($"[ColyseusManager] Joining WorldRoom with server URL: {serverUrl} and playerId: {AuthManager.Instance.PlayerId} and kingdomId: {AuthManager.Instance.KingdomId}");
                room = await client.JoinOrCreate<WorldRoomState>("world", new Dictionary<string, object>
                {
                    { "playerId",  AuthManager.Instance.PlayerId  },
                    { "kingdomId", AuthManager.Instance.KingdomId },
                });

                Debug.Log("[ColyseusManager] Connected to WorldRoom");

                RegisterHandlers();
                return;
            }
            catch (System.Exception e)
            {
                Debug.LogError($"[ColyseusManager] Connection failed: {e.Message}");
                if (isDestroyed) return;
                await Task.Delay(5000);
            }
        }
    }

    private void RegisterHandlers()
    {
        room.OnMessage<SyncMarchesMessage>("sync_marches", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Syncing {msg.marches?.Count} marches");
            foreach (var march in msg.marches)
                MarchManager.Instance?.MoveMarchMarker(march);
        });

        room.OnMessage<KingdomCommander>("commander_unlocked", (kc) =>
        {
            Debug.Log($"[ColyseusManager] Commander unlocked: {kc.Id}");
            CommanderManager.Instance?.AddKingdomCommander(kc);
        });

        room.OnMessage<CommanderProgressMessage>("commander_progress", (progress) =>
        {
            Debug.Log($"[ColyseusManager] {progress.Name} +{progress.GainedXp} XP (level {progress.Level})");
            CommanderManager.Instance?.ApplyCommanderProgress(progress);
        });

        room.OnMessage<MarchStartedMessage>("march_started", (msg) =>
        {
            Debug.Log($"[ColyseusManager] March started: {msg.march.id}");
            MarchManager.Instance?.SpawnMarchMarker(msg.march);
        });

        room.OnMessage<MarchUpdatedMessage>("march_updated", (msg) =>
        {
            Debug.Log($"[ColyseusManager] March updated: {msg.marchId} → {msg.status}");
            MarchManager.Instance?.UpdateMarchMarker(msg.marchId, msg.status, msg.returnsAt);
        });

        room.OnMessage<MarchMovedMessage>("march_moved", (msg) =>
        {
            Debug.Log($"[ColyseusManager] March moved: {msg.march.id}");
            MarchManager.Instance?.MoveMarchMarker(msg.march);
        });

        room.OnMessage<MarchReaimedMessage>("march_reaimed", (msg) =>
        {
            MarchManager.Instance?.ReaimMarchMarker(msg);
        });

        room.OnMessage<MarchRetimedMessage>("march_retimed", (msg) =>
        {
            MarchManager.Instance?.RetimeMarchMarker(msg);
        });

        room.OnMessage<MarchRemovedMessage>("march_removed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] March removed: {msg.marchId}");
            MarchManager.Instance?.RemoveMarchMarker(msg.marchId);
            CombatantEffectStore.Forget(msg.marchId);
        });

        room.OnMessage<MarchFormationChangedMessage>("march_formation_changed", (msg) =>
        {
            MarchManager.Instance?.UpdateMarchFormation(msg);
        });

        room.OnMessage<MarchEmoteMessage>("march_emote", (msg) =>
        {
            MarchEmoteBubbles.Instance?.Show(msg.marchId, msg.emote);
        });

        room.OnMessage<MarchTroopsChangedMessage>("march_troops_changed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] March troops changed: {msg.marchId} ({msg.troops?.Length ?? 0} rows)");
            MarchManager.Instance?.UpdateMarchTroops(msg.marchId, msg.troops);
        });

        room.OnMessage<KingdomTroopsChangedMessage>("kingdom_troops_changed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Kingdom troops changed: {msg.kingdomId} ({msg.troops?.Length ?? 0} rows)");
            TroopManager.Instance?.SetKingdomTroops(msg.troops);
        });

        room.OnMessage<KingdomResourcesMessage>("kingdom_resources", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Kingdom resources: {msg.kingdomId} food={msg.food} (+{msg.foodPerHour}/hr) @ {msg.serverTime}");
            ResourceManager.Instance?.ApplySnapshot(msg);
        });

        room.OnMessage<KingdomPowerChangedMessage>("kingdom_power_changed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Kingdom power changed: {msg.kingdomId} → {msg.totalPower}");
            WorldMapManager.Instance?.UpdateKingdomPower(msg.kingdomId, msg.totalPower);
        });

        room.OnMessage<ServerTimeMessage>("server_time", (msg) =>
        {
            ServerClock.Sync(msg.now);
            Debug.Log($"[ColyseusManager] Server clock synced @ {msg.now}");
        });

        room.OnMessage<PongMessage>("pong", (msg) =>
        {
            double rtt = pingSentAt > 0
                ? System.DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - pingSentAt
                : 0;
            ServerClock.Sync(msg.now, rtt);

            if (rtt > 0)
            {
                LastPingMs = Mathf.RoundToInt((float)rtt);
                OnPing?.Invoke(LastPingMs);
            }
        });

        room.OnMessage<SiegeAlertMessage>("siege_alert", (msg) =>
        {
            Debug.Log($"[ColyseusManager] SIEGE ALERT: march {msg.marchId}");
        });

        room.OnMessage<BattleEndedMessage>("battle_ended", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Battle ended: {msg.battleId}");
            BattleRoster.Clear(msg.battleId);

            if (msg.armies != null)
            {
                foreach (BattleEndedArmy army in msg.armies)
                {
                    if (army == null) continue;
                    CombatantRegistry.Get(army.armyId)?.SetCombat(false);
                }
            }
        });

        room.OnMessage<BattleResultMessage>("battle_result", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Battle result received");
        });

        room.OnMessage<BuildingDoneMessage>("building_done", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Building done: {msg.buildingType} → level {msg.newLevel}");
            BuildingManager.Instance?.OnBuildingCompleted(msg.buildingId, msg.newLevel);
            if (msg.buildingType == "castle")
            {
                WorldMapManager.Instance?.OwnKingdomMarker?.SetCastleLevel(msg.newLevel);
            }
        });

        room.OnMessage<TroopsDoneMessage>("troops_done", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Troops trained: {msg.count} {msg.troopType}");
        });

        room.OnMessage<NpcSpawnedMessage>("npc_spawned", (msg) =>
        {
            NpcManager.Instance?.HandleNpcSpawned(msg.npc);
        });

        room.OnMessage<NpcStatusChangedMessage>("npc_status_changed", (msg) =>
        {
            NpcManager.Instance?.HandleNpcStatusChanged(msg.npcId, msg.status, msg.engagedKingdomIds);
        });

        room.OnMessage<NpcRemovedMessage>("npc_removed", (msg) =>
        {
            NpcManager.Instance?.HandleNpcRemoved(msg.npcId);
        });

        room.OnMessage<NpcMovedMessage>("npc_moved", (msg) =>
        {
            NpcManager.Instance?.HandleNpcMoved(msg.npcId, msg.mapX, msg.mapY, msg.durationMs);
        });

        room.OnMessage<NpcTroopsChangedMessage>("npc_troops_changed", (msg) =>
        {
            NpcManager.Instance?.HandleNpcTroopsChanged(msg.npcId, msg.troops);
        });

        room.OnMessage<BattlefieldCellsMessage>("battlefield_cells", (msg) =>
        {
            BattlefieldManager.Instance?.HandleCellsChanged(msg.cellSize, msg.cells);
        });

        room.OnMessage<NodesSpawnedMessage>("nodes_spawned", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Nodes spawned: {msg.nodes?.Length ?? 0}");
            NodeManager.Instance?.HandleNodesSpawned(msg.nodes);
        });

        room.OnMessage<NodesRemovedMessage>("nodes_removed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Nodes removed: {msg.nodes?.Length ?? 0}");
            NodeManager.Instance?.HandleNodesRemoved(msg.nodes);
        });

        room.OnMessage<NodeDataChangedMessage>("node_data_changed", (msg) =>
        {
            NodeManager.Instance?.HandleNodeDataChanged(msg.nodeId, msg.data);
        });

        room.OnMessage<CraftingCompletedMessage>("crafting_completed", (msg) =>
        {
            CraftingClient.RaiseCompleted(msg);
        });

        room.OnMessage<WildGatheredMessage>("wild_gathered", (msg) =>
        {
            if (NodeManager.Instance == null || !NodeManager.Instance.TryGetNode(msg.nodeId, out NodeMarker marker)) return;
            DamagePopupManager.Instance?.SpawnSkillPopup(marker.transform, $"+{msg.quantity} {msg.name}");
        });

        room.OnMessage<NodeOccupancyChangedMessage>("node_occupancy_changed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Node {msg.nodeId} occupancy → {msg.occupantPlayerName ?? "free"}");
            NodeManager.Instance?.HandleNodeOccupancyChanged(msg);
        });

        room.OnMessage<AllianceBuildingPlacedMessage>("alliance_building_placed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Alliance building placed: {msg.building?.id}");
            AllianceBuildingManager.Instance?.HandleBuildingPlaced(msg.building);
        });

        room.OnMessage<AllianceBuildingChangedMessage>("alliance_building_changed", (msg) =>
        {
            AllianceBuildingManager.Instance?.HandleBuildingChanged(msg.building);
        });

        room.OnMessage<AllianceBuildingRemovedMessage>("alliance_building_removed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Alliance building removed: {msg.buildingId}");
            AllianceBuildingManager.Instance?.HandleBuildingRemoved(msg.buildingId);
        });

        room.OnMessage<BattleArmiesDamagedMessage>("battle_armies_damaged", (msg) =>
        {
            if (msg.entries == null) return;
            foreach (BattleArmyDamageEntry entry in msg.entries)
            {
                if (entry == null) continue;
                BattleRoster.Note(msg.battleId, entry.combatantId);
                if (entry.damage <= 0 && (entry.hits == null || entry.hits.Length == 0)) continue;
                Combatant combatant = CombatantRegistry.Get(entry.combatantId);
                if (combatant == null) continue;
                combatant.SetCombat(true);
                combatant.TakeDamage(ToDamageHits(entry), msg.turnMs);
            }
        });

        room.OnMessage<BattleArmiesHealedMessage>("battle_armies_healed", (msg) =>
        {
            if (msg.entries == null) return;
            foreach (BattleArmyHealEntry entry in msg.entries)
            {
                if (entry == null) continue;
                CombatantRegistry.Get(entry.combatantId)?.Heal(entry.heals, msg.turnMs);
            }
        });

        room.OnMessage<BattleRageChangedMessage>("battle_rage_changed", (msg) =>
        {
            if (msg.entries == null) return;
            foreach (BattleArmyRageEntry entry in msg.entries)
            {
                if (entry == null) continue;
                BattleRoster.Note(msg.battleId, entry.combatantId);
                Combatant combatant = CombatantRegistry.Get(entry.combatantId);
                if (combatant == null) continue;
                combatant.SetCombat(true);
                combatant.SetRage(entry.rage, msg.maxRage);
            }
        });

        room.OnMessage<BattleSkillsCastMessage>("battle_skills_cast", (msg) =>
        {
            if (msg.entries == null) return;
            foreach (BattleSkillCastEntry entry in msg.entries)
            {
                if (entry == null) continue;
                CombatantRegistry.Get(entry.combatantId)?.ShowSkillCast(entry);
            }
        });

        room.OnMessage<BattleSkillsTriggeredMessage>("battle_skills_triggered", (msg) =>
        {
            if (msg.entries == null) return;
            foreach (BattleSkillTriggerEntry entry in msg.entries)
            {
                if (entry == null) continue;
                CombatantRegistry.Get(entry.combatantId)?.ShowSkillTrigger(entry.skillName);
            }
        });

        room.OnMessage<BattleDebuffsAppliedMessage>("battle_debuffs_applied", (msg) =>
        {
            if (msg.entries == null) return;
            foreach (BattleDebuffEntry entry in msg.entries)
            {
                if (entry == null) continue;
                CombatantRegistry.Get(entry.combatantId)?.ShowDebuff(entry.debuff);
            }
        });

        room.OnMessage<CombatantEffectsMessage>("combatant_effects", (msg) =>
        {
            if (msg.complete) CombatantEffectStore.Replace(msg.entries);
            else if (msg.entries != null)
                foreach (CombatantEffectsEntry entry in msg.entries)
                    CombatantEffectStore.Apply(entry);
        });

        room.OnMessage<SkillCastRejectedMessage>("skill_cast_rejected", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Cast refused for {msg.marchId}: {msg.error}");
            CombatantRegistry.Get(msg.marchId)?.OnSkillCastRejected(msg.error);
        });

        room.OnMessage<ChatMessage>("chat_message", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Chat [{msg.channel}] {msg.senderUsername}: {msg.content}");
            ChatStore.Instance.Add(ChatStore.FromMessage(msg, AuthManager.Instance?.PlayerId));
        });

        room.OnMessage<ChatHistoryMessage>("chat_history", (msg) =>
        {
            if (msg.messages == null) return;
            Debug.Log($"[ColyseusManager] Chat history: {msg.messages.Length} message(s)");
            foreach (var m in msg.messages)
            {
                ChatStore.Instance.Add(ChatStore.FromMessage(m, AuthManager.Instance?.PlayerId));
            }
        });

        room.OnMessage<InventoryChangedMessage>("inventory_changed", (msg) =>
        {
            Debug.Log("[ColyseusManager] Inventory changed — refreshing");
            Inventory.Instance?.RefreshInventory();
        });

        room.OnMessage<NewMailMessage>("new_mail", (msg) =>
        {
            Debug.Log($"[ColyseusManager] New mail [{msg.category}] from {msg.senderName}");
            MailManager.instance?.ReceiveMail(msg.ToMailDto());
        });

        room.OnMessage<AllianceMemberMessage>("alliance_member_joined", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Alliance member joined: {msg.username} ({msg.rank})");
            AllianceManager.Instance.HandleMemberJoined(msg.allianceId, msg.ToMemberDto());
        });

        room.OnMessage<AllianceMemberMessage>("alliance_member_rank_changed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Alliance member rank changed: {msg.username} → {msg.rank}");
            AllianceManager.Instance.HandleMemberRankChanged(msg.allianceId, msg.ToMemberDto());
        });

        room.OnMessage<AllianceMemberRemovedMessage>("alliance_member_removed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Alliance member removed: {msg.playerId} ({msg.reason})");
            AllianceManager.Instance.HandleMemberRemoved(msg.allianceId, msg.playerId, msg.reason);
        });

        room.OnMessage<SessionInfoMessage>("session_info", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Session info: {msg.username} [{msg.allianceTag}]");
            AuthManager.Instance?.ApplySessionInfo(msg.username, msg.allianceTag, msg.allianceId);
        });

        room.OnMessage<ChatSentMessage>("chat_sent", (msg) =>
        {
            ChatStore.Instance.Confirm(msg.clientRef, msg.channel, msg.id);
        });

        room.OnMessage<AllianceChangedMessage>("alliance_changed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Alliance changed → {msg.allianceId ?? "none"}");
            AuthManager.Instance?.SetAllianceTag(msg.allianceTag, msg.allianceId);
            AllianceManager.Instance.HandleAllianceChanged(msg.allianceId);
        });

        room.OnMessage<KingdomAllianceChangedMessage>("kingdom_alliance_changed", (msg) =>
        {
            Debug.Log($"[ColyseusManager] Kingdom alliance changed: {msg.playerId} → {msg.allianceTag ?? "none"}");
            WorldMapManager.Instance?.UpdateKingdomAllianceTag(msg.playerId, msg.allianceTag);
        });

        room.OnMessage<ChatErrorMessage>("chat_error", (msg) =>
        {
            Debug.LogWarning($"[ColyseusManager] Chat error: {msg.error}");
            ChatStore.Instance.FailPending(msg.clientRef);
            ChatManager.Instance?.HandleChatError(msg);
        });

        room.OnLeave += (code) =>
        {
            Debug.LogWarning($"[ColyseusManager] Disconnected (code {code}) — reconnecting...");
            _ = Connect();
        };

        InvokeRepeating(nameof(Ping), 30f, 30f);
    }

    private static Damage[] ToDamageHits(BattleArmyDamageEntry entry)
    {
        if (entry.hits == null || entry.hits.Length == 0)
            return new Damage[] { new Damage(DamageType.Normal, entry.damage, false) };

        Damage[] hits = new Damage[entry.hits.Length];
        for (int hitIndex = 0; hitIndex < entry.hits.Length; hitIndex++)
        {
            BattleDamageHit hit = entry.hits[hitIndex];
            hits[hitIndex] = new Damage(Damage.Parse(hit.type), hit.amount, hit.isCrit)
            {
                hp = hit.hp,
                isSkill = hit.skill,
                dot = string.IsNullOrEmpty(hit.dot) ? null : hit.dot,
                outcome = string.IsNullOrEmpty(hit.outcome) ? null : hit.outcome,
            };
        }
        return hits;
    }

    public void Send(string type, object data)
    {
        room?.Send(type, data);
    }

    public void SendChat(string content, string channel, string sentToId, string sentToAllianceId, string replyToId, string clientRef)
    {
        room?.Send("send_chat", new { content, channel, sentToId, sentToAllianceId, replyToId, clientRef });
    }

    public void SendCastSkill(string marchId, string skillId = null)
    {
        room?.Send("cast_skill", new { marchId, skillId });
    }

    public void SendDevCommand(string raw)
    {
        room?.Send("dev_command", new { raw });
    }

    public void Ping()
    {
        if (room == null) return;
        pingSentAt = System.DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        room.Send("ping", new { t = pingSentAt });
    }

    private async void OnDestroy()
    {
        isDestroyed = true;
        if (room != null)
            await room.Leave();
    }
}

public partial class MarchTroopState : Schema
{
    [Preserve] public MarchTroopState() { }

    [Type(0, "string")] public string troopId = default(string);
    [Type(1, "string")] public string name = default(string);
    [Type(2, "string")] public string type = default(string);
    [Type(3, "number")] public float count = default(float);
    [Type(4, "number")] public float woundedCount = default(float);
}

public partial class MarchState : Schema
{
    [Preserve] public MarchState() { }

    [Type(0, "string")] public string id = default(string);
    [Type(1, "string")] public string attackerKingdomId = default(string);
    [Type(2, "string")] public string targetKingdomId = default(string);
    [Type(3, "string")] public string status = default(string);
    [Type(4, "array", typeof(ArraySchema<MarchTroopState>))]
    public ArraySchema<MarchTroopState> troops = null;
    [Type(5, "number")] public float startX = default(float);
    [Type(6, "number")] public float startY = default(float);
    [Type(7, "number")] public float endX = default(float);
    [Type(8, "number")] public float endY = default(float);
    [Type(9, "string")] public string pathPoints = default(string);
    [Type(10, "string")] public string departedAt = default(string);
    [Type(11, "string")] public string arrivesAt = default(string);
    [Type(12, "string")] public string returnsAt = default(string);
    [Type(13, "number")] public float standoffRadius = default(float);
}

public partial class WorldRoomState : Schema
{
    [Preserve] public WorldRoomState() { }

    [Type(0, "map", typeof(MapSchema<MarchState>))]
    public MapSchema<MarchState> marches = null;
}

[System.Serializable]
public class SyncMarchesMessage
{
    public List<MarchData> marches;
}

[System.Serializable]
public class MarchStartedMessage
{
    public MarchData march;
}

[System.Serializable]
public class MarchUpdatedMessage
{
    public string marchId;
    public string status;
    public string returnsAt;
}

[System.Serializable]
public class MarchRemovedMessage
{
    public string marchId;
}

[System.Serializable]
public class MarchEmoteMessage
{
    public string marchId;
    public string emote;
}

[System.Serializable]
public class MarchFormationChangedMessage
{
    public string marchId;
    public string formation;
    public string formationPhase;
    public string formationPhaseEndsAt;
    public float formationFacing;
}

[System.Serializable]
public class MarchTroopsChangedMessage
{
    public string marchId;
    public MarchTroopRow[] troops;
}

[System.Serializable]
public class MarchMovedMessage
{
    public MarchData march;
}

[System.Serializable]
public class MarchRetimedMessage
{
    public string marchId;
    public float startX;
    public float startY;
    public string pathPoints;
    public string departedAt;
    public string arrivesAt;
    public string returnsAt;
}

[System.Serializable]
public class MarchReaimedMessage
{
    public string marchId;
    public string status;
    public float startX;
    public float startY;
    public float endX;
    public float endY;
    public string departedAt;
    public string arrivesAt;
}

[System.Serializable]
public class KingdomTroopsChangedMessage
{
    public string kingdomId;
    public KingdomTroopRow[] troops;
}

[System.Serializable]
public class KingdomPowerChangedMessage
{
    public string kingdomId;
    public long totalPower;
}

[System.Serializable]
public class KingdomResourcesMessage
{
    public string kingdomId;

    public long food;
    public long wood;
    public long stone;
    public long iron;
    public long gold;

    public int foodPerHour;
    public int woodPerHour;
    public int stonePerHour;
    public int ironPerHour;
    public int goldPerHour;

    public string serverTime;
}

[System.Serializable]
public class ServerTimeMessage
{
    public long now;
}

[System.Serializable]
public class PongMessage
{
    public long now;
    public long t;
}

[System.Serializable]
public class KingdomTroopRow
{
    public string id;
    public string kingdomId;
    public string troopId;
    public string type;
    public string name;
    public int count;
    public int woundedCount;
    public string updatedAt;
}

[System.Serializable]
public class SiegeAlertMessage
{
    public string marchId;
    public string attackerKingdomId;
    public string siegeExpiresAt;
}

[System.Serializable]
public class BattleResultMessage
{
    public string battleId;
    public int totalTurns;
    public string startedAt;
    public string endedAt;
    public BattleReportArmy[] armies;
    public BattleTurnRecord[] turnHistory;
}

[System.Serializable]
public class BattleReportArmy
{
    public string armyId;
    public bool won;
    public string marchId;
    public string kingdomId;
    public string npcId;
    public BattleReportTroopGroup[] troopGroups;
}

[System.Serializable]
public class BattleReportTroopGroup
{
    public string troopId;
    public string name;
    public string type;
    public int healthyCount;
    public int woundedCount;
}

[System.Serializable]
public class BattleTurnRecord
{
    public int turnNumber;
    public BattleTurnArmyRecord[] armies;
}

[System.Serializable]
public class BattleTurnArmyRecord
{
    public string armyId;
    public int damageDealt;
    public int deadTaken;
    public int woundedTaken;
    public int healthyAfter;
}

[System.Serializable]
public class BuildingDoneMessage
{
    public string buildingId;
    public string buildingType;
    public int newLevel;
}

[System.Serializable]
public class TroopsDoneMessage
{
    public string troopType;
    public int count;
}

[System.Serializable]
public class ChatMessage
{
    public string id;
    public string senderId;
    public string senderUsername;
    public string senderAllianceTag;
    public string channel;
    public string sentToId;
    public string sentToAllianceId;
    public string content;
    public string replyToId;
    public bool isSystemMessage;
    public string createdAt;
}

[System.Serializable]
public class ChatHistoryMessage
{
    public ChatMessage[] messages;
}

[System.Serializable]
public class InventoryChangedMessage { }

[System.Serializable]
public class NewMailMessage
{
    public string id;
    public string category;
    public string senderId;
    public string senderName;
    public string title;
    public string preview;
    public bool hasAttachments;
    public bool isRead;
    public bool isClaimed;
    public string createdAt;

    public MailDto ToMailDto()
    {
        return new MailDto
        {
            Id = id,
            Category = category,
            SenderId = senderId,
            SenderName = senderName,
            Title = title,
            Preview = preview,
            HasAttachments = hasAttachments,
            IsRead = isRead,
            IsClaimed = isClaimed,
            CreatedAt = System.DateTime.TryParse(
                createdAt,
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal,
                out System.DateTime parsed)
                ? parsed
                : System.DateTime.UtcNow,
        };
    }
}

[System.Serializable]
public class AllianceChangedMessage
{
    public string allianceId;
    public string allianceTag;
}

[System.Serializable]
public class KingdomAllianceChangedMessage
{
    public string playerId;
    public string allianceTag;
}

[System.Serializable]
public class SessionInfoMessage
{
    public string playerId;
    public string username;
    public string allianceId;
    public string allianceTag;
}

[System.Serializable]
public class AllianceMemberMessage
{
    public string allianceId;
    public string playerId;
    public string username;
    public long power;
    public string rank;
    public string rankName;
    public int level;
    public bool isOffice;
    public string joinedAt;

    public AllianceMemberDto ToMemberDto()
    {
        return new AllianceMemberDto
        {
            PlayerId = playerId,
            Username = username,
            Power = power,
            Rank = rank,
            RankName = rankName,
            Level = level,
            IsOffice = isOffice,
            JoinedAt = System.DateTime.TryParse(joinedAt, out System.DateTime parsed)
                ? parsed
                : System.DateTime.UtcNow,
        };
    }
}

[System.Serializable]
public class AllianceMemberRemovedMessage
{
    public string allianceId;
    public string playerId;
    public string reason;
}

[System.Serializable]
public class ChatSentMessage
{
    public string clientRef;
    public string id;
    public string channel;
    public string createdAt;
}

[System.Serializable]
public class ChatErrorMessage
{
    public string clientRef;
    public string error;
    public int retryAfterMs;
}

[System.Serializable]
public class NpcSpawnedMessage
{
    public NpcData npc;
}

[System.Serializable]
public class NpcStatusChangedMessage
{
    public string npcId;
    public string status;
    public string[] engagedKingdomIds;
}

[System.Serializable]
public class BattlefieldCellsMessage
{
    public float cellSize;
    public BattlefieldCellData[] cells;
}

[System.Serializable]
public class NpcTroopsChangedMessage
{
    public string npcId;
    public MarchTroopRow[] troops;
}

[System.Serializable]
public class NpcMovedMessage
{
    public string npcId;
    public float mapX;
    public float mapY;
    public int durationMs;
}

[System.Serializable]
public class NpcRemovedMessage
{
    public string npcId;
}

[System.Serializable]
public class NodesSpawnedMessage
{
    public NodeData[] nodes;
}

[System.Serializable]
public class NodesRemovedMessage
{
    public NodeRemovedEntry[] nodes;
}

[System.Serializable]
public class NodeRemovedEntry
{
    public string nodeId;
    public string category;
}

[System.Serializable]
public class NodeDataChangedMessage
{
    public string nodeId;
    public NodeResourceData data;
}

[System.Serializable]
public class NodeOccupancyChangedMessage
{
    public string nodeId;
    public string occupiedByMarchId;
    public string occupantKingdomId;
    public string occupantKingdomName;
    public string occupantPlayerName;
}

[System.Serializable]
public class BattleArmiesDamagedMessage
{
    public string battleId;
    public int turnMs;
    public BattleArmyDamageEntry[] entries;
}

[System.Serializable]
public class BattleSkillsCastMessage
{
    public string battleId;
    public BattleSkillCastEntry[] entries;
}

[System.Serializable]
public class BattleSkillsTriggeredMessage
{
    public string battleId;
    public BattleSkillTriggerEntry[] entries;
}

[System.Serializable]
public class BattleSkillTriggerEntry
{
    public string combatantId;
    public string skillId;
    public string skillName;
}

[System.Serializable]
public class BattleDebuffsAppliedMessage
{
    public string battleId;
    public BattleDebuffEntry[] entries;
}

[System.Serializable]
public class BattleDebuffEntry
{
    public string combatantId;
    public string debuff;
}

[System.Serializable]
public class BattleSkillCastEntry
{
    public string combatantId;
    public string targetCombatantId;
    public string skillId;
    public string skillName;
    public string animationKey;
}

[System.Serializable]
public class SkillCastRejectedMessage
{
    public string marchId;
    public string skillId;
    public string error;
}

[System.Serializable]
public class BattleArmiesHealedMessage
{
    public string battleId;
    public int turnMs;
    public BattleArmyHealEntry[] entries;
}

[System.Serializable]
public class BattleArmyHealEntry
{
    public string combatantId;
    public int[] heals;
}

[System.Serializable]
public class BattleRageChangedMessage
{
    public string battleId;
    public int maxRage;
    public BattleArmyRageEntry[] entries;
}

[System.Serializable]
public class BattleArmyRageEntry
{
    public string combatantId;
    public int rage;
}

[System.Serializable]
public class BattleArmyDamageEntry
{
    public string combatantId;
    public int damage;
    public BattleDamageHit[] hits;
}

[System.Serializable]
public class BattleDamageHit
{
    public int amount;
    public int hp;
    public string type;
    public bool isCrit;
    public bool skill;
    public string dot;
    public string outcome;
}

[System.Serializable]
public class BattleEndedMessage
{
    public string battleId;
    public BattleEndedArmy[] armies;
}

[System.Serializable]
public class BattleEndedArmy
{
    public string armyId;
    public bool won;
    public string marchId;
    public string kingdomId;
    public string npcId;
}