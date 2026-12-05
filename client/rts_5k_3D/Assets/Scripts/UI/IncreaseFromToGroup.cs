using UnityEngine;
using UnityEngine.UI;
using TMPro;

public class IncreaseFromToGroup : MonoBehaviour
{
    [SerializeField] private Image increasingItemIcon;
    [SerializeField] private TextMeshProUGUI increasingItemTitleText;
    [SerializeField] private TextMeshProUGUI increasingFromValueText;
    [SerializeField] private TextMeshProUGUI increasingToValueText;

    public void Set(string title, int from, int to)
    {
        if (increasingItemTitleText != null) increasingItemTitleText.text = title;
        if (increasingFromValueText != null) increasingFromValueText.text = UIUtils.FormatNumberComma(from);
        if (increasingToValueText != null) increasingToValueText.text = UIUtils.FormatNumberComma(to);
    }
}
