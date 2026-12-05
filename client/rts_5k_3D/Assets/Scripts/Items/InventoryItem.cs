using System;
using System.Globalization;
using UnityEngine;

public class InventoryItem
{
    public const string TargetTrainingQueue = "trainingQueue";
    public const string TargetCommander = "commander";

    private string Id { get; set; }
    private string ItemId { get; set; }
    private string Key { get; set; }
    private string Name { get; set; }
    private string Description { get; set; }
    private string IconKey { get; set; }
    private string Type { get; set; }
    private string Category { get; set; }
    private string Rarity { get; set; }
    private string Kind { get; set; }
    private string Resource { get; set; }
    private string Target { get; set; }
    private int Amount { get; set; }
    private int DurationSeconds { get; set; }
    private int Quantity { get; set; }
    private bool Usable { get; set; }
    private bool BulkUsable { get; set; }

    private InventoryItem() { }

    public static InventoryItem FromDto(InventoryItemDto dto)
    {
        return new InventoryItem
        {
            Id = dto.Id,
            ItemId = dto.ItemId,
            Key = dto.Key,
            Name = dto.Name,
            Description = dto.Description,
            IconKey = dto.IconKey,
            Type = dto.Type,
            Category = dto.Category,
            Rarity = dto.Rarity,
            Kind = dto.Kind,
            Resource = dto.Resource,
            Target = dto.Target,
            Amount = dto.Amount ?? 0,
            DurationSeconds = dto.DurationSeconds ?? 0,
            Quantity = dto.Quantity,
            Usable = dto.Usable,
            BulkUsable = dto.BulkUsable,
        };
    }

    public static InventoryItem FromMailAttachmentDto(MailAttachmentDto dto)
    {
        return new InventoryItem
        {
            Id = dto.Id,
            ItemId = dto.ItemId,
            Key = dto.Key,
            Name = dto.Name,
            IconKey = dto.IconKey,
            Rarity = dto.Rarity,
            Amount = dto.Amount,
            Quantity = dto.Quantity,
        };
    }

    public string GetId() => Id;
    public string GetItemId() => ItemId;
    public string GetKey() => Key;
    public string GetName() => Name;
    public string GetDescription() => Description;
    public string GetIconKey() => IconKey;
    public string GetItemType() => Type;
    public string GetCategory() => Category;
    public string GetRarity() => Rarity;
    public string GetKind() => Kind;
    public string GetResource() => Resource;
    public string GetTarget() => Target;
    public int GetAmount() => Amount;
    public int GetDurationSeconds() => DurationSeconds;
    public int GetQuantity() => Quantity;
    public bool IsUsable() => Usable;
    public bool IsBulkUsable() => BulkUsable;
    public bool NeedsTarget() => !string.IsNullOrEmpty(Target);

    public InventoryItem Clone() => (InventoryItem)MemberwiseClone();

    public void AddQuantity(int delta)
    {
        Quantity += delta;
    }

    public void SetQuantity(int quantity)
    {
        Quantity = quantity;
    }

    public string GetPackLabel()
    {
        if (DurationSeconds > 0) return FormatDuration(DurationSeconds);
        if (Amount > 0) return Abbreviate(Amount);
        return "";
    }

    public string GetDisplayName()
    {
        string pack = GetPackLabel();
        return string.IsNullOrEmpty(pack) ? Name : $"{Name} x{pack}";
    }

    public static string Abbreviate(long value)
    {
        if (value >= 1_000_000) return Compact(value / 1_000_000d) + "M";
        if (value >= 1_000) return Compact(value / 1_000d) + "K";
        return value.ToString(CultureInfo.InvariantCulture);
    }

    public static string FormatDuration(int seconds)
    {
        if (seconds >= 86_400) return Compact(seconds / 86_400d) + "d";
        if (seconds >= 3_600) return Compact(seconds / 3_600d) + "h";
        if (seconds >= 60) return Compact(seconds / 60d) + "m";
        return seconds.ToString(CultureInfo.InvariantCulture) + "s";
    }

    private static string Compact(double value)
    {
        double rounded = Math.Round(value, 1);
        return rounded % 1 == 0
            ? rounded.ToString("0", CultureInfo.InvariantCulture)
            : rounded.ToString("0.#", CultureInfo.InvariantCulture);
    }
}
