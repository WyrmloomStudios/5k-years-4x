using System;
using System.Globalization;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class BattleReportArmyColumn : MonoBehaviour
{
    private const string NpcPortraitPrefix = "Assets/npcs/portraits/";

    [Header("Identity")]
    [SerializeField] private Image background;
    [SerializeField] private Image avatarImage;
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI coordinateText;
    [SerializeField] private TextMeshProUGUI powerText;

    [Header("Commanders")]
    [SerializeField] private GameObject[] commanderRows;
    [SerializeField] private Image[] commanderIcons;
    [SerializeField] private TextMeshProUGUI[] commanderTexts;

    [Header("Stats")]
    [SerializeField] private TextMeshProUGUI troopsValue;
    [SerializeField] private TextMeshProUGUI healValue;
    [SerializeField] private TextMeshProUGUI deadValue;
    [SerializeField] private TextMeshProUGUI woundedValue;
    [SerializeField] private TextMeshProUGUI remainingValue;
    [SerializeField] private Button troopDetailButton;

    [Header("Colours")]
    [SerializeField] private Color friendlyTint = new Color(0.16f, 0.24f, 0.2f, 1f);
    [SerializeField] private Color hostileTint = new Color(0.27f, 0.15f, 0.15f, 1f);
    [SerializeField] private Color lossColor = new Color(0.95f, 0.36f, 0.32f, 1f);
    [SerializeField] private Color gainColor = new Color(0.45f, 0.85f, 0.5f, 1f);
    [SerializeField] private Color neutralValueColor = new Color(0.925f, 0.894f, 0.824f, 1f);

    public event Action<BattleMailArmy> TroopDetailRequested;

    private BattleMailArmy army;

    private void Awake()
    {
        if (troopDetailButton != null) troopDetailButton.onClick.AddListener(OnTroopDetailClicked);
    }

    private void OnTroopDetailClicked()
    {
        if (army != null) TroopDetailRequested?.Invoke(army);
    }

    public void Bind(BattleMailArmy boundArmy, bool hostile)
    {
        army = boundArmy;
        gameObject.SetActive(boundArmy != null);
        if (boundArmy == null) return;

        if (background != null) background.color = hostile ? hostileTint : friendlyTint;
        nameText.text = boundArmy.DisplayName;
        coordinateText.text = boundArmy.Position != null
            ? $"X:{Mathf.RoundToInt(boundArmy.Position.X)} Y:{Mathf.RoundToInt(boundArmy.Position.Y)}"
            : "";
        BindPower(boundArmy.PowerAfter - boundArmy.PowerBefore);
        BindCommanders(boundArmy);

        troopsValue.text = Count(boundArmy.Troops);
        healValue.text = Count(boundArmy.Healed);
        deadValue.text = Count(boundArmy.Deaths);
        woundedValue.text = Count(boundArmy.Wounded);
        remainingValue.text = Count(boundArmy.Remaining);
        healValue.color = boundArmy.Healed > 0 ? gainColor : neutralValueColor;
        deadValue.color = boundArmy.Deaths > 0 ? lossColor : neutralValueColor;
        woundedValue.color = boundArmy.Wounded > 0 ? lossColor : neutralValueColor;
    }

    private void BindPower(double powerChange)
    {
        string sign = powerChange > 0 ? "+" : powerChange < 0 ? "-" : "";
        Color color = powerChange < 0 ? lossColor : powerChange > 0 ? gainColor : neutralValueColor;
        powerText.text = $"Power <color=#{ColorUtility.ToHtmlStringRGB(color)}>{sign}{Abbreviate(Math.Abs(powerChange))}</color>";
    }

    private void BindCommanders(BattleMailArmy boundArmy)
    {
        for (int rowIndex = 0; rowIndex < commanderRows.Length; rowIndex++)
        {
            string text = null;
            string iconKey = null;
            if (boundArmy.IsNpc)
            {
                if (rowIndex == 0)
                {
                    text = boundArmy.NpcLevel.HasValue ? $"Lvl. {boundArmy.NpcLevel.Value} {boundArmy.DisplayName}" : boundArmy.DisplayName;
                    iconKey = NpcPortraitKey(boundArmy);
                }
            }
            else if (boundArmy.Commanders != null && rowIndex < boundArmy.Commanders.Count)
            {
                BattleMailCommander commander = boundArmy.Commanders[rowIndex];
                text = $"Lvl. {commander.Level} {commander.Name}";
                iconKey = commander.IconKey;
            }

            commanderRows[rowIndex].SetActive(text != null);
            if (text == null) continue;
            commanderTexts[rowIndex].text = text;
            LoadIcon(commanderIcons[rowIndex], iconKey, $"commander{rowIndex}");
        }

        string avatarKey = boundArmy.IsNpc
            ? NpcPortraitKey(boundArmy)
            : boundArmy.Commanders != null && boundArmy.Commanders.Count > 0 ? boundArmy.Commanders[0].IconKey : null;
        LoadIcon(avatarImage, avatarKey, "avatar");
    }

    private static string NpcPortraitKey(BattleMailArmy boundArmy) =>
        string.IsNullOrEmpty(boundArmy.NpcPortraitKey) ? null : NpcPortraitPrefix + boundArmy.NpcPortraitKey;

    private void LoadIcon(Image target, string key, string slot)
    {
        if (target == null) return;
        AddressableLoader loader = AddressableLoader.For(gameObject);
        loader.Release(slot);
        target.sprite = null;
        target.enabled = false;
        if (string.IsNullOrEmpty(key)) return;
        loader.LoadSprite(key, sprite =>
        {
            if (target == null) return;
            target.sprite = sprite;
            target.enabled = sprite != null;
        }, slot);
    }

    public static string Count(int value) => value.ToString("N0", CultureInfo.InvariantCulture);

    public static string Abbreviate(double value)
    {
        if (value >= 1_000_000_000d) return (value / 1_000_000_000d).ToString("0.0", CultureInfo.InvariantCulture) + "B";
        if (value >= 1_000_000d) return (value / 1_000_000d).ToString("0.0", CultureInfo.InvariantCulture) + "M";
        if (value >= 1_000d) return (value / 1_000d).ToString("0.0", CultureInfo.InvariantCulture) + "K";
        return Math.Round(value).ToString("0", CultureInfo.InvariantCulture);
    }
}
