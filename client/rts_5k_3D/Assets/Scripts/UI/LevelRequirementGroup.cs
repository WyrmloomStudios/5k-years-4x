using UnityEngine;
using TMPro;

public class LevelRequirementGroup : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI requiredLevelText;
    [SerializeField] private TextMeshProUGUI currentLevelText;

    public void Set(int requiredLevel, int currentLevel)
    {
        if (requiredLevelText != null) requiredLevelText.text = requiredLevel.ToString();
        if (currentLevelText != null) currentLevelText.text = currentLevel.ToString();
    }
}
