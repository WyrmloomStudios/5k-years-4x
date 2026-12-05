using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class AllianceInviteRow : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private Button acceptButton;
    [SerializeField] private Button declineButton;

    private AllianceInviteDto invite;
    private Action<AllianceInviteDto, bool> onRespond;

    private void Awake()
    {
        if (acceptButton != null) acceptButton.onClick.AddListener(() => onRespond?.Invoke(invite, true));
        if (declineButton != null) declineButton.onClick.AddListener(() => onRespond?.Invoke(invite, false));
    }

    public void Bind(AllianceInviteDto invite, Action<AllianceInviteDto, bool> onRespond)
    {
        this.invite = invite;
        this.onRespond = onRespond;
        if (nameText != null && invite?.Alliance != null)
            nameText.text = $"Invited to [{invite.Alliance.Tag}] {invite.Alliance.Name}";
    }

    public void SetBusy(bool busy)
    {
        if (acceptButton != null) acceptButton.interactable = !busy;
        if (declineButton != null) declineButton.interactable = !busy;
    }
}
