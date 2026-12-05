using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class ChatMessageDetail : MonoBehaviour {
    [SerializeField] private TextMeshProUGUI messageText;
    [SerializeField] private TextMeshProUGUI senderNameText;
    [SerializeField] private TextMeshProUGUI senderAllianceTagText;

    [Header("Styling")]
    [SerializeField] private Color normalColor = Color.white;
    [SerializeField] private Color systemColor = new Color(1f, 0.82f, 0.4f);

    private MessageData messageData;

    private readonly List<RectTransform> rebuildTargets = new List<RectTransform>();
    private readonly List<TextMeshProUGUI> meshUpdateTargets = new List<TextMeshProUGUI>();

    private HorizontalAlignmentOptions defaultHorizontalAlignment;
    private bool defaultAlignmentCaptured;

    void Awake() {
        CaptureDefaultAlignment();
    }

    public virtual void Init(MessageData messageData) {
        this.messageData = messageData;
        messageText.text = BuildMessageLine(this.messageData);

        CaptureDefaultAlignment();
        messageText.isRightToLeftText = this.messageData.isRtl;
        messageText.horizontalAlignment = this.messageData.isRtl
            ? HorizontalAlignmentOptions.Right
            : defaultHorizontalAlignment;

        if (senderNameText != null) {
            senderNameText.text = this.messageData.senderName + ":";
        }
        if (senderAllianceTagText != null) {
            senderAllianceTagText.text = this.messageData.senderAllianceTag;
        }

        Color color = this.messageData.isSystem ? systemColor : normalColor;
        messageText.color = color;
        if (senderNameText != null) senderNameText.color = color;
        if (senderAllianceTagText != null) senderAllianceTagText.color = color;
    }

    protected virtual string BuildMessageLine(MessageData data) {
        return data.message;
    }

    private void CaptureDefaultAlignment() {
        if (defaultAlignmentCaptured || messageText == null) return;
        defaultHorizontalAlignment = messageText.horizontalAlignment;
        defaultAlignmentCaptured = true;
    }

    public void RebuildLayout() {
        meshUpdateTargets.Clear();
        GetComponentsInChildren(true, meshUpdateTargets);
        for (int index = 0; index < meshUpdateTargets.Count; index++) {
            meshUpdateTargets[index].ForceMeshUpdate();
        }
        meshUpdateTargets.Clear();

        rebuildTargets.Clear();
        GetComponentsInChildren(true, rebuildTargets);
        for (int pass = 0; pass < 2; pass++) {
            for (int index = rebuildTargets.Count - 1; index >= 0; index--) {
                LayoutRebuilder.ForceRebuildLayoutImmediate(rebuildTargets[index]);
            }
        }
        rebuildTargets.Clear();
    }
}
