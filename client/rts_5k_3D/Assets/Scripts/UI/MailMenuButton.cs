using UnityEngine;
using UnityEngine.UI;
using TMPro;

public class MailMenuButton : MonoBehaviour
{
    [SerializeField] private MailPanel mailPanel;
    [SerializeField] private TextMeshProUGUI notificationAmountText;
    [SerializeField] private GameObject notificationObject;


    public void Awake()
    {
        GetComponent<Button>().onClick.AddListener(OnClick);
    }

    private void Start()
    {
        if (MailManager.instance == null)
        {
            Debug.LogError("[MailMenuButton] MailManager.instance is null in Start — is the MailManager in the scene?");
            return;
        }

        MailManager.instance.OnUnreadCountChanged += UpdateNotificationAmount;
        UpdateNotificationAmount(MailManager.instance.UnreadCount);
    }

    private void OnDestroy()
    {
        if (MailManager.instance != null)
            MailManager.instance.OnUnreadCountChanged -= UpdateNotificationAmount;
    }

    public void OnClick()
    {
        mailPanel.GetComponent<MenuPanel>().Open();
    }

    public void UpdateNotificationAmount(int amount)
    {
        notificationAmountText.text = amount.ToString();
        notificationObject.SetActive(amount > 0);
    }
}