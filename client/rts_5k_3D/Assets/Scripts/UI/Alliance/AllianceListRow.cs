using System;
using System.Globalization;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class AllianceListRow : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI detailText;
    [SerializeField] private Button actionButton;
    [SerializeField] private TextMeshProUGUI actionLabel;

    private AllianceDto alliance;
    private Action<AllianceDto> onAction;

    private void Awake()
    {
        if (actionButton != null) actionButton.onClick.AddListener(() => onAction?.Invoke(alliance));
    }

    public void Bind(AllianceDto alliance, Action<AllianceDto> onAction)
    {
        this.alliance = alliance;
        this.onAction = onAction;

        if (nameText != null) nameText.text = $"[{alliance.Tag}] {alliance.Name}";
        if (detailText != null)
        {
            string members = alliance.MemberCount.ToString("N0", CultureInfo.InvariantCulture);
            detailText.text = $"{members} members · {JoinTypeLabel(alliance.JoinType)} · {alliance.Language}";
        }
        if (actionLabel != null) actionLabel.text = alliance.JoinType == "open" ? "Join" : "Apply";
        if (actionButton != null) actionButton.interactable = alliance.JoinType != "invite_only";
    }

    public void SetBusy(bool busy)
    {
        if (actionButton != null) actionButton.interactable = !busy && alliance != null && alliance.JoinType != "invite_only";
    }

    private static string JoinTypeLabel(string joinType)
    {
        switch (joinType)
        {
            case "open": return "Open";
            case "invite_only": return "Invite only";
            default: return "Application";
        }
    }
}
