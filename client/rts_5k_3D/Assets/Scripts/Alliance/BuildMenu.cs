using TMPro;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UI;

public class BuildMenu : MonoBehaviour
{
    public static BuildMenu Current { get; private set; }

    [SerializeField] private TextMeshProUGUI coordsText;
    [SerializeField] private Button flagButton;
    [SerializeField] private TextMeshProUGUI flagDetailText;
    [SerializeField] private Button cancelButton;

    private Vector2Int coord;

    private void Awake()
    {
        if (Current != null && Current != this) Current.Close();
        Current = this;
        if (flagButton != null) flagButton.onClick.AddListener(OnFlagClicked);
        if (cancelButton != null) cancelButton.onClick.AddListener(Close);
    }

    private void OnDestroy()
    {
        if (Current == this) Current = null;
    }

    public void Show(Vector2Int tile)
    {
        coord = tile;
        if (coordsText != null) coordsText.text = $"X: {coord.x}  Y: {coord.y}";

        bool inAlliance = AllianceManager.Instance.IsInAlliance;
        bool canBuild = inAlliance && AllianceRanks.Get(AllianceManager.Instance.MyRank).CanBuild;
        if (flagButton != null) flagButton.interactable = canBuild;
        if (flagDetailText != null)
        {
            flagDetailText.text = !inAlliance
                ? "Join an alliance to build"
                : !canBuild
                    ? "R4 or an officer must place it"
                    : "2h base build, faster with troops. Must touch your territory.";
        }
        gameObject.SetActive(true);
    }

    private void Update()
    {
        Keyboard keyboard = Keyboard.current;
        if (keyboard != null && keyboard.escapeKey.wasPressedThisFrame) Close();
    }

    private void OnFlagClicked()
    {
        AllianceBuildingManager.Instance?.BeginPlacement(coord, "flag");
        Close();
    }

    public void Close()
    {
        if (this == null) return;
        Destroy(gameObject);
    }
}
