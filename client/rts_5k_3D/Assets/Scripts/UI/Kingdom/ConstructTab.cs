using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class ConstructTab : MonoBehaviour
{
    [SerializeField] private string category = "all";
    [SerializeField] private Image background;
    [SerializeField] private Button button;
    [SerializeField] private TextMeshProUGUI label;

    public string Category => category;

    public void Bind(Action<string> onSelected)
    {
        button.onClick.RemoveAllListeners();
        button.onClick.AddListener(() => onSelected?.Invoke(category));
    }

    public void SetSelected(bool selected, Color selectedColor, Color idleColor)
    {
        background.color = selected ? selectedColor : idleColor;
    }
}
