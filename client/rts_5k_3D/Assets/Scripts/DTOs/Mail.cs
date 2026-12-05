using System;
using System.Collections.Generic;
using Newtonsoft.Json;

public class MailDto : Game.Mail.IMailDeletable, Game.Mail.IMailItem
{
    [JsonProperty("id")] public string Id { get; set; }
    [JsonProperty("category")] public string Category { get; set; }
    [JsonProperty("senderId")] public string SenderId { get; set; }
    [JsonProperty("senderName")] public string SenderName { get; set; }
    [JsonProperty("title")] public string Title { get; set; }
    [JsonProperty("preview")] public string Preview { get; set; }
    [JsonProperty("hasAttachments")] public bool HasAttachments { get; set; }
    [JsonProperty("isFavorite")] public bool IsFavorite { get; set; }
    [JsonProperty("isRead")] public bool IsRead { get; set; }
    [JsonProperty("isClaimed")] public bool IsClaimed { get; set; }
    [JsonProperty("createdAt")] public DateTime CreatedAt { get; set; }
}

public class ReportSkillDto : Skill
{
    [JsonProperty("level")] public int Level { get; set; }
}

public class MailDetailDto : Game.Mail.IMailDeletable
{
    [JsonProperty("id")] public string Id { get; set; }
    [JsonProperty("category")] public string Category { get; set; }
    [JsonProperty("senderId")] public string SenderId { get; set; }
    [JsonProperty("senderName")] public string SenderName { get; set; }
    [JsonProperty("title")] public string Title { get; set; }
    [JsonProperty("body")] public string Body { get; set; }
    [JsonProperty("payload")] public Dictionary<string, object> Payload { get; set; }
    [JsonProperty("hasAttachments")] public bool HasAttachments { get; set; }
    [JsonProperty("isFavorite")] public bool IsFavorite { get; set; }
    [JsonProperty("readAt")] public DateTime? ReadAt { get; set; }
    [JsonProperty("claimedAt")] public DateTime? ClaimedAt { get; set; }
    [JsonProperty("expiresAt")] public DateTime? ExpiresAt { get; set; }
    [JsonProperty("createdAt")] public DateTime CreatedAt { get; set; }
    [JsonProperty("attachments")] public MailAttachmentDto[] Attachments { get; set; }

    public bool IsClaimed => ClaimedAt.HasValue;
}

public class MailAttachmentDto
{
    [JsonProperty("id")] public string Id { get; set; }
    [JsonProperty("itemId")] public string ItemId { get; set; }
    [JsonProperty("amount")] public int Amount { get; set; }
    [JsonProperty("quantity")] public int Quantity { get; set; }
    [JsonProperty("key")] public string Key { get; set; }
    [JsonProperty("name")] public string Name { get; set; }
    [JsonProperty("iconKey")] public string IconKey { get; set; }
    [JsonProperty("rarity")] public string Rarity { get; set; }
}

public class MailCursorDto
{
    [JsonProperty("before")] public string Before { get; set; }
    [JsonProperty("beforeId")] public string BeforeId { get; set; }
}

public class MailListResponse
{
    [JsonProperty("mail")] public MailDto[] Mail { get; set; }
    [JsonProperty("nextCursor")] public MailCursorDto NextCursor { get; set; }
}

public class MailDetailResponse
{
    [JsonProperty("mail")] public MailDetailDto Mail { get; set; }
}

public class MailUnreadCountResponse
{
    [JsonProperty("count")] public int Count { get; set; }
}

public class MailReadResponse
{
    [JsonProperty("updated")] public int Updated { get; set; }
}

public class MailDeleteResponse
{
    [JsonProperty("deleted")] public int Deleted { get; set; }
}

public class MailFavoriteResponse
{
    [JsonProperty("mailId")] public string MailId { get; set; }
    [JsonProperty("isFavorite")] public bool IsFavorite { get; set; }
}

public class MailClaimedItemDto
{
    [JsonProperty("itemId")] public string ItemId { get; set; }
    [JsonProperty("quantity")] public int Quantity { get; set; }
}

public class MailClaimResponse
{
    [JsonProperty("mailId")] public string MailId { get; set; }
    [JsonProperty("items")] public MailClaimedItemDto[] Items { get; set; }
}

public class MailClaimAllResponse
{
    [JsonProperty("claimed")] public MailClaimResponse[] Claimed { get; set; }
}

public class MailAttachmentClaimResponse
{
    [JsonProperty("attachmentId")] public string AttachmentId { get; set; }
    [JsonProperty("mailId")] public string MailId { get; set; }
    [JsonProperty("itemId")] public string ItemId { get; set; }
    [JsonProperty("quantity")] public int Quantity { get; set; }
    [JsonProperty("mailFullyClaimed")] public bool MailFullyClaimed { get; set; }
}
