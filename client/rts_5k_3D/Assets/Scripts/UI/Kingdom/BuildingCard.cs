using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class BuildingCard : MonoBehaviour
{
    [SerializeField] private Image background;
    [SerializeField] private Image icon;
    [SerializeField] private Button button;
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI ownedText;
    [SerializeField] private TextMeshProUGUI costText;
    [SerializeField] private TextMeshProUGUI statusText;
    [SerializeField] private Color unlockedIconTint = Color.white;
    [SerializeField] private Color lockedIconTint = new Color(0.6f, 0.6f, 0.6f, 1f);

    public void Show(string displayName, string owned, string cost, Sprite sprite, Color backgroundColor, bool locked, Action onPick)
    {
        nameText.text = displayName;
        ownedText.text = owned;
        costText.text = cost;
        background.color = backgroundColor;
        icon.sprite = sprite;
        icon.enabled = sprite != null;
        icon.color = locked ? lockedIconTint : unlockedIconTint;
        button.interactable = !locked;
        button.onClick.RemoveAllListeners();
        if (onPick != null) button.onClick.AddListener(() => onPick());
    }

    public void SetStatus(string text, Color color)
    {
        statusText.text = text;
        statusText.color = color;
    }
}
