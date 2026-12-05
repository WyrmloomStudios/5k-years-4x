using System;
using System.Globalization;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class AllianceMemberRow : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI rankText;
    [SerializeField] private TextMeshProUGUI powerText;
    [SerializeField] private Button promoteButton;
    [SerializeField] private Button demoteButton;
    [SerializeField] private Button kickButton;
    [SerializeField] private Button transferButton;

    private AllianceMemberDto member;
    private Action<AllianceMemberDto, string> onSetRank;
    private Action<AllianceMemberDto> onKick;
    private string promoteTo;
    private string demoteTo;

    private void Awake()
    {
        if (promoteButton != null) promoteButton.onClick.AddListener(() => onSetRank?.Invoke(member, promoteTo));
        if (demoteButton != null) demoteButton.onClick.AddListener(() => onSetRank?.Invoke(member, demoteTo));
        if (transferButton != null) transferButton.onClick.AddListener(() => onSetRank?.Invoke(member, "leader"));
        if (kickButton != null) kickButton.onClick.AddListener(() => onKick?.Invoke(member));
    }

    public void Bind(
        AllianceMemberDto member,
        string viewerRank,
        bool isSelf,
        Action<AllianceMemberDto, string> onSetRank,
        Action<AllianceMemberDto> onKick)
    {
        this.member = member;
        this.onSetRank = onSetRank;
        this.onKick = onKick;

        if (nameText != null) nameText.text = isSelf ? $"{member.Username} (you)" : member.Username;
        if (rankText != null) rankText.text = member.RankName;
        if (powerText != null) powerText.text = member.Power.ToString("N0", CultureInfo.InvariantCulture);

        promoteTo = isSelf ? null : AllianceRanks.NextUp(viewerRank, member.Rank);
        demoteTo = isSelf ? null : AllianceRanks.NextDown(viewerRank, member.Rank);
        bool canKick = !isSelf && AllianceRanks.CanKick(viewerRank, member.Rank);
        bool canTransfer = !isSelf && viewerRank == "leader";

        Show(promoteButton, promoteTo != null);
        Show(demoteButton, demoteTo != null);
        Show(kickButton, canKick);
        Show(transferButton, canTransfer);
    }

    public void SetBusy(bool busy)
    {
        foreach (Button button in new[] { promoteButton, demoteButton, kickButton, transferButton })
        {
            if (button != null) button.interactable = !busy;
        }
    }

    private static void Show(Button button, bool visible)
    {
        if (button == null) return;
        button.gameObject.SetActive(visible);
        button.interactable = true;
    }
}
