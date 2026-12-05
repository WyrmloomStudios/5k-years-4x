using UnityEngine;
using TMPro;
using UnityEngine.UI;

public class Pill : MonoBehaviour
{
    [SerializeField]
    private TMP_Text label;
    [SerializeField]
    private Image background;

    public string text;
    public Color color;

    public void SetText(string text, Color color = default)
    {
        label.text = text;
        label.color = color;
    }

    public void SetColor(Color color)
    {
        background.color = color;
    }
}