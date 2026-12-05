using System.Collections.Generic;
using UnityEngine;
using TMPro;

public class KingdomBuilding : MonoBehaviour
{
    [Header("UI Elements")]
    [SerializeField] private GameObject buildingDetailContainer;
    [SerializeField] private TextMeshProUGUI buildingNameText;
    [SerializeField] private TextMeshProUGUI buildingLevelText;
    [SerializeField] private float plateLift = 0.6f;

    public int Level { get; private set; }
    public string BuildingId { get; private set; }
    public string BuildingName { get; private set; }

    public BuildingLevelConfigDto CurrentLevel { get; private set; }
    public BuildingLevelConfigDto NextLevel { get; private set; }

    public bool CanUpgrade => NextLevel != null;
    public bool IsDecoration => config?.Categories != null && config.Categories.Contains("decoration");

    public UpgradeCostDto UpgradeCost => NextLevel?.CostToReach;
    public LevelRequirementsDto UpgradeRequirements => NextLevel?.RestrictionsOrNull();

    private BuildingTypeConfigDto config;

    public event System.Action Changed;

    public void NotifyChanged() => Changed?.Invoke();

    public float TopY
    {
        get
        {
            float top = transform.position.y;
            foreach (Renderer meshRenderer in GetComponentsInChildren<Renderer>())
            {
                if (meshRenderer.GetComponentInParent<Canvas>() != null) continue;
                top = Mathf.Max(top, meshRenderer.bounds.max.y);
            }
            return top;
        }
    }

    public void InitializeUIElements(BuildingDefinition def, BuildingTypeConfigDto config, int level)
    {
        BuildingId = def.Id;
        BuildingName = def.DisplayName;
        this.config = config;

        buildingNameText.text = BuildingName;
        SetLevel(level);
        buildingDetailContainer.SetActive(!IsDecoration);
        if (!IsDecoration) PlacePlate();
    }

    public void SetLevel(int level)
    {
        Level = level;
        CurrentLevel = config?.GetLevel(level);
        NextLevel = config?.GetLevel(level + 1);
        buildingLevelText.text = $"{Level}";
        Changed?.Invoke();
    }

    public IEnumerable<StatChange> GetUpgradeImprovements()
    {
        if (CurrentLevel?.Production == null || NextLevel?.Production == null)
            yield break;

        foreach (var resource in StatChange.ResourceIds)
        {
            int from = CurrentLevel.Production.Get(resource);
            int to = NextLevel.Production.Get(resource);
            if (from != to)
                yield return new StatChange(resource, from, to);
        }
    }

    private void PlacePlate()
    {
        Canvas plate = buildingDetailContainer != null ? buildingDetailContainer.GetComponentInParent<Canvas>() : null;
        if (plate == null) return;
        plate.transform.position = new Vector3(transform.position.x, TopY + plateLift, transform.position.z);
    }
}

public static class BuildingLevelConfigExtensions
{
    public static LevelRequirementsDto RestrictionsOrNull(this BuildingLevelConfigDto level) => level?.RequirementsToReach;
}
