using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class ResourceGroup : MonoBehaviour {
    public TextMeshProUGUI resourceText;
    public Resource resourceType;
    public Image resourceIcon;

    public long amount = 0;
    private string lastText;

    private void OnEnable() {
        ResourceManager.Instance.OnResourcesChanged += Refresh;
    }

    private void OnDisable() {
        ResourceManager.Instance.OnResourcesChanged -= Refresh;
    }

    private void Refresh() {
        long newAmount = ResourceManager.Instance.GetAmount(resourceType);
        if (newAmount == amount) return;
        amount = newAmount;

        string formatted = UIUtils.FormatNumberCompact(amount);
        if (formatted == lastText) return;
        lastText = formatted;
        resourceText.text = formatted;
    }
}