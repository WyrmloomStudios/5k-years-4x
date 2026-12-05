using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class AllianceRequestRow : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI messageText;
    [SerializeField] private Button acceptButton;
    [SerializeField] private Button declineButton;

    private AllianceRequestDto request;
    private Action<AllianceRequestDto, bool> onRespond;

    private void Awake()
    {
        if (acceptButton != null) acceptButton.onClick.AddListener(() => onRespond?.Invoke(request, true));
        if (declineButton != null) declineButton.onClick.AddListener(() => onRespond?.Invoke(request, false));
    }

    public void Bind(AllianceRequestDto request, Action<AllianceRequestDto, bool> onRespond)
    {
        this.request = request;
        this.onRespond = onRespond;
        if (nameText != null) nameText.text = request.Username;
        if (messageText != null)
        {
            bool hasMessage = !string.IsNullOrWhiteSpace(request.Message);
            messageText.text = hasMessage ? request.Message : "No message";
            messageText.gameObject.SetActive(true);
        }
    }

    public void SetBusy(bool busy)
    {
        if (acceptButton != null) acceptButton.interactable = !busy;
        if (declineButton != null) declineButton.interactable = !busy;
    }
}
