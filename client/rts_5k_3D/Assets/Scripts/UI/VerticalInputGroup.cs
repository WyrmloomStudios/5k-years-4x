using UnityEngine;
using UnityEngine.UI;
using TMPro;

public class VerticalInputGroup : MonoBehaviour
{
    [Header("Settings")]
    [SerializeField] private string labelText;

    [Header("References")]
    [SerializeField] private TMP_InputField inputField;
    [SerializeField] private TextMeshProUGUI label;

    private void Awake()
    {
        label.text = labelText;
    }
}