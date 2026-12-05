public class ChatMessageSimple : ChatMessageDetail {
    protected override string BuildMessageLine(MessageData data) {
        string allianceTag = string.IsNullOrEmpty(data.senderAllianceTag)
            ? string.Empty
            : $"<b>{data.senderAllianceTag}</b> ";
        string senderName = string.IsNullOrEmpty(data.senderName)
            ? string.Empty
            : $"{data.senderName}: ";
        return allianceTag + senderName + data.message;
    }
}
