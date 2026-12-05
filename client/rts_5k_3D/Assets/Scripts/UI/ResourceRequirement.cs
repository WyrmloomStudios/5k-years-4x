using UnityEngine;
using UnityEngine.UI;
using TMPro;

public class ResourceRequirement : MonoBehaviour
{
    [SerializeField] private Image resourceIcon;
    [SerializeField] private TextMeshProUGUI resourceValueText;

    public void Set(int amount)
    {
        if (resourceValueText != null) resourceValueText.text = UIUtils.FormatNumberCompact(amount);
    }
}
