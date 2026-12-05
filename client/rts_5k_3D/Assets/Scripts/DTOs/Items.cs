using System.Collections.Generic;
using Newtonsoft.Json;

public class InventoryResponse
{
    [JsonProperty("inventory")]
    public InventoryItemDto[] Inventory { get; set; }
}

public class InventoryItemDto
{
    [JsonProperty("id")]
    public string Id { get; set; }

    [JsonProperty("itemId")]
    public string ItemId { get; set; }

    [JsonProperty("key")]
    public string Key { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; }

    [JsonProperty("iconKey")]
    public string IconKey { get; set; }

    [JsonProperty("type")]
    public string Type { get; set; }

    [JsonProperty("rarity")]
    public string Rarity { get; set; }

    [JsonProperty("quantity")]
    public int Quantity { get; set; }

    [JsonProperty("amount")]
    public int? Amount { get; set; }

    [JsonProperty("kind")]
    public string Kind { get; set; }

    [JsonProperty("description")]
    public string Description { get; set; }

    [JsonProperty("category")]
    public string Category { get; set; }

    [JsonProperty("durationSeconds")]
    public int? DurationSeconds { get; set; }

    [JsonProperty("resource")]
    public string Resource { get; set; }

    [JsonProperty("usable")]
    public bool Usable { get; set; }

    [JsonProperty("bulkUsable")]
    public bool BulkUsable { get; set; }

    [JsonProperty("target")]
    public string Target { get; set; }
}

public class UseItemRequest
{
    [JsonProperty("itemId")] public string ItemId { get; set; }
    [JsonProperty("quantity")] public int Quantity { get; set; }
    [JsonProperty("idempotencyKey")] public string IdempotencyKey { get; set; }
    [JsonProperty("trainingQueueId", NullValueHandling = NullValueHandling.Ignore)] public string TrainingQueueId { get; set; }
    [JsonProperty("commanderId", NullValueHandling = NullValueHandling.Ignore)] public string CommanderId { get; set; }
}

public class TrainingQueueResponse
{
    [JsonProperty("queue")] public TrainingQueueDto[] Queue { get; set; }
}

public class TrainingQueueDto
{
    [JsonProperty("id")] public string Id { get; set; }
    [JsonProperty("troopType")] public string TroopType { get; set; }
    [JsonProperty("count")] public int Count { get; set; }
    [JsonProperty("finishesAt")] public System.DateTime FinishesAt { get; set; }
}

public class InventoryItemDetailResponse
{
    [JsonProperty("item")]
    public InventoryItemDetailDto Item { get; set; }
}

public class InventoryItemDetailDto : InventoryItemDto
{
    [JsonProperty("description")]
    public string Description { get; set; }

    [JsonProperty("equipmentSlot")]
    public string EquipmentSlot { get; set; }

    [JsonProperty("stackSize")]
    public int StackSize { get; set; }

    [JsonProperty("value")]
    public int Value { get; set; }

    [JsonProperty("requiredLevel")]
    public int RequiredLevel { get; set; }

    [JsonProperty("attributes")]
    public Dictionary<string, float> Attributes { get; set; }

    [JsonProperty("statLines")]
    public GearStatLine[] StatLines { get; set; }

    [JsonProperty("effect")]
    public Dictionary<string, object> Effect { get; set; }

    [JsonProperty("usable")]
    public bool Usable { get; set; }
}

public class GearStatLine
{
    [JsonProperty("stat")] public string Stat { get; set; }
    [JsonProperty("amount")] public float Amount { get; set; }
}

public class EquippedGear
{
    [JsonProperty("slot")] public string Slot { get; set; }
    [JsonProperty("itemId")] public string ItemId { get; set; }
    [JsonProperty("key")] public string Key { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("iconKey")] public string IconKey { get; set; }
    [JsonProperty("rarity")] public string Rarity { get; set; }
    [JsonProperty("requiredLevel")] public int RequiredLevel { get; set; }
    [JsonProperty("quantity")] public int Quantity { get; set; }
    [JsonProperty("attributes")] public Dictionary<string, float> Attributes { get; set; }
    [JsonProperty("statLines")] public GearStatLine[] StatLines { get; set; }
}

public class UseItemResultDto
{
    [JsonProperty("itemId")]
    public string ItemId { get; set; }

    [JsonProperty("used")]
    public int Used { get; set; }

    [JsonProperty("remaining")]
    public int Remaining { get; set; }

    [JsonProperty("kind")]
    public string Kind { get; set; }

    [JsonProperty("result")]
    public Dictionary<string, object> Result { get; set; }
}
