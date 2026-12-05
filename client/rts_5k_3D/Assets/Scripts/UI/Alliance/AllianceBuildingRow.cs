using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class AllianceBuildingRow : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI coordsText;
    [SerializeField] private TextMeshProUGUI statusText;
    [SerializeField] private Button locateButton;
    [SerializeField] private Button demolishButton;
    [SerializeField] private TextMeshProUGUI demolishText;

    private AllianceBuildingData data;
    private Action<AllianceBuildingData> onLocate;
    private Action<AllianceBuildingData> onDemolish;
    private float demolishArmedUntil;

    private void Awake()
    {
        if (locateButton != null) locateButton.onClick.AddListener(() => onLocate?.Invoke(data));
        if (demolishButton != null) demolishButton.onClick.AddListener(OnDemolishClicked);
    }

    public void Bind(
        AllianceBuildingData building,
        bool canDemolish,
        Action<AllianceBuildingData> locate,
        Action<AllianceBuildingData> demolish)
    {
        data = building;
        onLocate = locate;
        onDemolish = demolish;

        if (nameText != null) nameText.text = AllianceBuildingPanel.TitleFor(building);
        if (coordsText != null) coordsText.text = $"X: {building.mapX}  Y: {building.mapY}";
        if (statusText != null)
        {
            DateTime now = ServerClock.UtcNow;
            statusText.text = building.IsBuilt
                ? $"Built · {building.garrisonTroops:N0} troops"
                : $"Building {Mathf.FloorToInt(building.Progress01(now) * 100f)}% · {AllianceBuildingData.FormatDuration(building.SecondsRemaining(now))} left";
        }
        if (demolishButton != null) demolishButton.gameObject.SetActive(canDemolish);
        ResetDemolish();
    }

    private void OnDemolishClicked()
    {
        if (Time.unscaledTime < demolishArmedUntil)
        {
            ResetDemolish();
            onDemolish?.Invoke(data);
            return;
        }
        demolishArmedUntil = Time.unscaledTime + 3f;
        if (demolishText != null) demolishText.text = "Confirm?";
    }

    private void Update()
    {
        if (demolishArmedUntil > 0f && Time.unscaledTime >= demolishArmedUntil) ResetDemolish();
    }

    private void ResetDemolish()
    {
        demolishArmedUntil = 0f;
        if (demolishText != null) demolishText.text = "Demolish";
    }

    public void SetBusy(bool busy)
    {
        if (locateButton != null) locateButton.interactable = !busy;
        if (demolishButton != null) demolishButton.interactable = !busy;
    }
}
