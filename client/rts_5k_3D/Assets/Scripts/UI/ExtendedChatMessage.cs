using UnityEngine;
using UnityEngine.UI;

public class ExtendedChatMessage : ChatMessageDetail {
    public Image avatarImage;

    public override void Init(MessageData messageData) {
        base.Init(messageData);
    }
}