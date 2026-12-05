using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class AllianceBuildingPanel : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI typeChipText;
    [SerializeField] private TextMeshProUGUI coordsText;
    [SerializeField] private Image emblemImage;
    [SerializeField] private TextMeshProUGUI titleText;
    [SerializeField] private TextMeshProUGUI progressValue;
    [SerializeField] private TextMeshProUGUI timeValue;
    [SerializeField] private TextMeshProUGUI ownerValue;
    [SerializeField] private Image progressFill;
    [SerializeField] private Button reinforceButton;
    [SerializeField] private Button recallButton;
    [SerializeField] private Button attackButton;

    private AllianceBuildingData data;
    private Action onReinforce;
    private Action onRecall;
    private bool ownAlliance;
    private bool hasOwnMarches;

    private void Awake()
    {
        if (reinforceButton != null) reinforceButton.onClick.AddListener(() => onReinforce?.Invoke());
        if (recallButton != null) recallButton.onClick.AddListener(() => onRecall?.Invoke());
        if (attackButton != null) attackButton.interactable = false;
    }

    public void Bind(Action reinforce, Action recall)
    {
        onReinforce = reinforce;
        onRecall = recall;
    }

    public void SetData(AllianceBuildingData buildingData)
    {
        data = buildingData;
        if (data == null) return;

        if (typeChipText != null) typeChipText.text = TitleFor(data).ToUpperInvariant();
        if (coordsText != null) coordsText.text = $"X: {data.mapX}   Y: {data.mapY}";
        if (titleText != null) titleText.text = TitleFor(data);
        if (ownerValue != null)
        {
            string tag = string.IsNullOrEmpty(data.allianceTag) ? "" : $"[{data.allianceTag}] ";
            ownerValue.text = $"{tag}{data.allianceName}";
        }
        Tick(ServerClock.UtcNow);
    }

    public void Tick(DateTime nowUtc)
    {
        if (data == null) return;
        float progress = data.IsBuilt ? 1f : data.Progress01(nowUtc);
        if (progressFill != null) progressFill.fillAmount = progress;
        if (progressValue != null) progressValue.text = data.IsBuilt ? "Built" : $"{Mathf.FloorToInt(progress * 100f)}%";
        if (timeValue != null) timeValue.text = data.IsBuilt ? "Complete" : AllianceBuildingData.FormatDuration(data.SecondsRemaining(nowUtc));
    }

    public void SetEmblem(Sprite sprite)
    {
        if (emblemImage == null) return;
        if (sprite != null) emblemImage.sprite = sprite;
        emblemImage.enabled = emblemImage.sprite != null;
    }

    public void SetViewer(bool isOwnAlliance)
    {
        ownAlliance = isOwnAlliance;
        ApplyButtons();
    }

    public void SetOwnGarrison(int troops, bool hasMarches)
    {
        hasOwnMarches = hasMarches;
        ApplyButtons();
    }

    private void ApplyButtons()
    {
        if (reinforceButton != null) reinforceButton.gameObject.SetActive(ownAlliance);
        if (recallButton != null) recallButton.gameObject.SetActive(ownAlliance && hasOwnMarches);
        if (attackButton != null) attackButton.gameObject.SetActive(!ownAlliance);
    }

    public void SetBusy(bool busy)
    {
        if (reinforceButton != null) reinforceButton.interactable = !busy;
        if (recallButton != null) recallButton.interactable = !busy;
    }

    public static string TitleFor(AllianceBuildingData buildingData)
    {
        switch (buildingData?.type)
        {
            case "flag": return "Alliance Flag";
            default: return "Alliance Building";
        }
    }
}
