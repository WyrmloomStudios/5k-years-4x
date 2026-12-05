using System;
using System.Collections.Generic;
using Cysharp.Threading.Tasks;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class InventoryTargetPicker : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI titleText;
    [SerializeField] private Transform optionList;
    [SerializeField] private Button optionTemplate;
    [SerializeField] private TextMeshProUGUI emptyText;
    [SerializeField] private Button closeButton;

    private readonly List<Button> spawnedOptions = new List<Button>();
    private Action<string> picked;
    private int showRequest;

    private void Awake()
    {
        closeButton.onClick.AddListener(Hide);
        optionTemplate.gameObject.SetActive(false);
    }

    public void Show(string target, Action<string> onPicked)
    {
        picked = onPicked;
        gameObject.SetActive(true);
        ClearOptions();
        int request = ++showRequest;
        if (target == InventoryItem.TargetTrainingQueue) ShowTrainingQueues(request).Forget();
        else if (target == InventoryItem.TargetCommander) ShowCommanders();
        else Hide();
    }

    public void Hide()
    {
        showRequest++;
        picked = null;
        ClearOptions();
        gameObject.SetActive(false);
    }

    private async UniTaskVoid ShowTrainingQueues(int request)
    {
        titleText.text = "Speed up which training?";
        SetEmpty("Loading...");
        TrainingQueueResponse response = null;
        try
        {
            response = await ApiClient.Instance.Get<TrainingQueueResponse>("/troops/queue");
        }
        catch (Exception e)
        {
            Debug.LogError($"[InventoryTargetPicker] Could not load training queues: {e.Message}");
        }
        if (this == null || request != showRequest) return;

        List<(string id, string label)> options = new List<(string id, string label)>();
        DateTime now = ServerClock.UtcNow;
        foreach (TrainingQueueDto queue in response?.Queue ?? Array.Empty<TrainingQueueDto>())
        {
            int secondsLeft = Mathf.Max(0, (int)(queue.FinishesAt.ToUniversalTime() - now).TotalSeconds);
            if (secondsLeft <= 0) continue;
            options.Add((queue.Id, $"{queue.Count:N0} {Capitalize(queue.TroopType)}  ·  {InventoryItem.FormatDuration(secondsLeft)} left"));
        }
        ShowOptions(options, "No troops are training right now.");
    }

    private void ShowCommanders()
    {
        titleText.text = "Give experience to which commander?";
        List<(string id, string label)> options = new List<(string id, string label)>();
        foreach (KingdomCommander commander in CommanderManager.Instance?.KingdomCommanders ?? new List<KingdomCommander>())
            options.Add((commander.Id, $"Lvl. {commander.Level} {commander.Name}"));
        ShowOptions(options, "You have no commanders yet.");
    }

    private void ShowOptions(List<(string id, string label)> options, string emptyMessage)
    {
        ClearOptions();
        SetEmpty(options.Count == 0 ? emptyMessage : null);
        foreach ((string id, string label) in options)
        {
            Button option = Instantiate(optionTemplate, optionList);
            option.gameObject.SetActive(true);
            option.GetComponentInChildren<TextMeshProUGUI>().text = label;
            string chosenId = id;
            option.onClick.AddListener(() => Choose(chosenId));
            spawnedOptions.Add(option);
        }
    }

    private void Choose(string id)
    {
        Action<string> callback = picked;
        Hide();
        callback?.Invoke(id);
    }

    private void SetEmpty(string message)
    {
        emptyText.gameObject.SetActive(!string.IsNullOrEmpty(message));
        emptyText.text = message ?? "";
    }

    private void ClearOptions()
    {
        foreach (Button option in spawnedOptions)
            if (option != null) Destroy(option.gameObject);
        spawnedOptions.Clear();
    }

    private static string Capitalize(string value) =>
        string.IsNullOrEmpty(value) ? "" : char.ToUpperInvariant(value[0]) + value.Substring(1);
}
