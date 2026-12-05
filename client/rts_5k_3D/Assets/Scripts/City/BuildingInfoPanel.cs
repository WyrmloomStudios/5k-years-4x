using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class BuildingInfoPanel : MonoBehaviour
{
    [SerializeField] private Canvas canvas;
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI levelText;
    [SerializeField] private TextMeshProUGUI stateText;
    [SerializeField] private Button upgradeButton;
    [SerializeField] private Button moveButton;
    [SerializeField] private Button destroyButton;
    [SerializeField] private float lift = 1.2f;

    private KingdomBuilding building;
    private global::Selectable owner;

    private void Awake()
    {
        if (upgradeButton != null) upgradeButton.onClick.AddListener(OnUpgradeClicked);
        if (moveButton != null) moveButton.onClick.AddListener(OnMoveClicked);
        if (destroyButton != null) destroyButton.onClick.AddListener(OnDestroyClicked);
    }

    public void Show(KingdomBuilding shownBuilding, global::Selectable selectable)
    {
        if (building != null) building.Changed -= Refresh;
        building = shownBuilding;
        owner = selectable;
        if (building != null) building.Changed += Refresh;

        if (canvas != null && canvas.worldCamera == null) canvas.worldCamera = Camera.main;
        PlaceAboveBuilding();
        Refresh();
        gameObject.SetActive(true);
    }

    public void Hide()
    {
        if (building != null) building.Changed -= Refresh;
        building = null;
        owner = null;
        gameObject.SetActive(false);
    }

    private void PlaceAboveBuilding()
    {
        if (building == null) return;
        Transform pivot = transform.parent != null ? transform.parent : transform;
        Vector3 parentScale = pivot.parent != null ? pivot.parent.lossyScale : Vector3.one;
        Vector3 inverse = new Vector3(Inverse(parentScale.x), Inverse(parentScale.y), Inverse(parentScale.z));
        ConstantScreenSize scaler = pivot.GetComponent<ConstantScreenSize>();
        if (scaler != null) scaler.SetBaseScale(inverse);
        pivot.localScale = inverse;
        pivot.position = new Vector3(building.transform.position.x, building.TopY + lift, building.transform.position.z);
    }

    private static float Inverse(float value) => Mathf.Abs(value) < 0.0001f ? 1f : 1f / value;

    private void Refresh()
    {
        if (building == null) return;
        bool decoration = building.IsDecoration;
        if (nameText != null) nameText.text = building.BuildingName;
        if (levelText != null)
        {
            levelText.text = $"Lv. {building.Level}";
            levelText.gameObject.SetActive(!decoration);
        }

        bool upgrading = BuildingManager.Instance != null
            && BuildingManager.Instance.TryGetEntry(building, out PlacedBuildingData entry)
            && entry.IsUpgrading;
        if (stateText != null)
        {
            stateText.text = upgrading ? "Upgrading" : building.CanUpgrade ? $"Next: Lv. {building.Level + 1}" : "Max level";
            stateText.gameObject.SetActive(!decoration);
        }
        if (upgradeButton != null)
        {
            upgradeButton.gameObject.SetActive(!decoration);
            upgradeButton.interactable = building.CanUpgrade && !upgrading;
        }
        if (destroyButton != null) destroyButton.gameObject.SetActive(decoration);
    }

    private void OnMoveClicked()
    {
        if (building == null || BuildingManager.Instance == null) return;
        if (!BuildingManager.Instance.TryGetEntry(building, out PlacedBuildingData entry)) return;
        global::Selectable selectable = owner;
        SelectionManager.Instance?.DeselectIf(selectable);
        BuildingPlacer.Instance?.BeginMove(entry);
    }

    private void OnDestroyClicked()
    {
        if (building == null || BuildingManager.Instance == null) return;
        if (!BuildingManager.Instance.TryGetEntry(building, out PlacedBuildingData entry)) return;
        global::Selectable selectable = owner;
        SelectionManager.Instance?.DeselectIf(selectable);
        _ = BuildingManager.Instance.RequestDemolish(entry);
    }

    private void OnUpgradeClicked()
    {
        if (building == null) return;
        BuildingUpgradePanel.Instance?.Show(building);
        SelectionManager.Instance?.DeselectIf(owner);
    }
}
