using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

public class SlidingInputField : MonoBehaviour
{
    [Header("Settings")]
    [SerializeField] private string labelText;
    [SerializeField] private bool wrap = true;

    [Header("References")]
    [SerializeField] private TMP_InputField inputField;
    [SerializeField] private TextMeshProUGUI label;
    [SerializeField] private Button previousButton;
    [SerializeField] private Button nextButton;

    [Header("Values")]
    public List<string> values = new List<string>();

    public event Action<int, string> ValueChanged;

    public int CurrentIndex { get; private set; }

    public string CurrentValue => HasValues ? values[CurrentIndex] : string.Empty;

    private bool HasValues => values != null && values.Count > 0;

    private void Awake()
    {
        previousButton.onClick.AddListener(OnPreviousButtonClicked);
        nextButton.onClick.AddListener(OnNextButtonClicked);
        inputField.onEndEdit.AddListener(OnInputEndEdit);

        if (label != null && !string.IsNullOrEmpty(labelText)) label.text = labelText;

        Refresh();
    }

    private void OnDestroy()
    {
        previousButton.onClick.RemoveListener(OnPreviousButtonClicked);
        nextButton.onClick.RemoveListener(OnNextButtonClicked);
        inputField.onEndEdit.RemoveListener(OnInputEndEdit);
    }

    public void SetValues(IEnumerable<string> newValues, int startIndex = 0)
    {
        values = newValues == null ? new List<string>() : new List<string>(newValues);
        CurrentIndex = HasValues ? Mathf.Clamp(startIndex, 0, values.Count - 1) : 0;
        Refresh();
    }

    public void SetIndex(int index)
    {
        if (!HasValues) return;

        int clamped = Mathf.Clamp(index, 0, values.Count - 1);
        if (clamped == CurrentIndex) return;

        CurrentIndex = clamped;
        Refresh();
        ValueChanged?.Invoke(CurrentIndex, CurrentValue);
    }

    public bool SelectValue(string value)
    {
        int index = IndexOf(value);
        if (index < 0) return false;

        SetIndex(index);
        return true;
    }

    private void OnPreviousButtonClicked() => Step(-1);

    private void OnNextButtonClicked() => Step(1);

    private void Step(int direction)
    {
        if (!HasValues) return;

        int target = CurrentIndex + direction;
        if (wrap) target = (target % values.Count + values.Count) % values.Count;

        SetIndex(target);
    }

    private void OnInputEndEdit(string text)
    {
        SelectValue(text);
        Refresh();
    }

    private int IndexOf(string value)
    {
        if (!HasValues || value == null) return -1;

        for (int i = 0; i < values.Count; i++)
        {
            if (string.Equals(values[i], value, StringComparison.OrdinalIgnoreCase)) return i;
        }

        return -1;
    }

    private void Refresh()
    {
        inputField.SetTextWithoutNotify(CurrentValue);

        bool canStep = HasValues && values.Count > 1;
        previousButton.interactable = canStep && (wrap || CurrentIndex > 0);
        nextButton.interactable = canStep && (wrap || CurrentIndex < values.Count - 1);
    }
}
