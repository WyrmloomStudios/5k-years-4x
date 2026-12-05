using System;
using UnityEngine;
using UnityEngine.UI;
using TMPro;


public class CommanderSelectionCard : MonoBehaviour
{
    private const string PlaceholderPortraitKey = "art/placeholders/commander_selection_card_portrait_ph";

    [SerializeField] public Sprite infantryImage;
    [SerializeField] public Sprite spearmanImage;
    [SerializeField] public Sprite archerImage;
    [SerializeField] public Sprite cavalryImage;

    [SerializeField] public Image backgroundImage;
    [SerializeField] public Image commanderImage;
    [SerializeField] public TextMeshProUGUI commanderLevelText;
    [SerializeField] public StarGroup commanderStarGroup;
    [SerializeField] public GameObject commanderTypeGroup;

    [Header("Activity")]
    [SerializeField] private GameObject activityBadge;
    [SerializeField] private TextMeshProUGUI activityText;
    [SerializeField] private Vector2 activityBadgeMargin = new Vector2(8f, 8f);
    [SerializeField] private float activityFontSize = 20f;
    [SerializeField] private Color activityBadgeColor = new Color(0.106f, 0.125f, 0.161f, 0.92f);
    [SerializeField] private Color activityTextColor = new Color(0.925f, 0.894f, 0.824f, 1f);
    [SerializeField] private float busyCardAlpha = 0.55f;

    public event Action<KingdomCommander> Clicked;

    public KingdomCommander Commander => commander;
    public bool IsBusy => !string.IsNullOrEmpty(activity);
    private KingdomCommander commander;
    private string activity;
    private Button button;
    private CanvasGroup canvasGroup;

    private void Awake()
    {
        button = GetComponent<Button>();
        if (button == null)
        {
            Debug.LogWarning($"[CommanderSelectionCard] No Button on {name}, card cannot be selected.");
            return;
        }

        button.onClick.AddListener(() =>
        {
            if (!IsBusy) Clicked?.Invoke(commander);
        });
    }

    public void SetActivity(string marchStatus)
    {
        activity = ActivityLabel(marchStatus);
        bool busy = IsBusy;
        if (busy) BuildActivityBadgeIfMissing();
        if (activityBadge != null && activityBadge.activeSelf != busy) activityBadge.SetActive(busy);
        if (busy && activityText != null) activityText.text = activity;
        if (button != null) button.interactable = !busy;
        if (canvasGroup == null) canvasGroup = GetComponent<CanvasGroup>();
        if (canvasGroup == null) canvasGroup = gameObject.AddComponent<CanvasGroup>();
        canvasGroup.alpha = busy ? busyCardAlpha : 1f;
    }

    public static string ActivityLabel(string marchStatus)
    {
        if (string.IsNullOrEmpty(marchStatus) || marchStatus == "arrived") return null;
        if (marchStatus == "broken") return "Retreating";
        return char.ToUpperInvariant(marchStatus[0]) + marchStatus.Substring(1);
    }

    private void BuildActivityBadgeIfMissing()
    {
        if (activityBadge != null) return;
        GameObject badge = new GameObject("ActivityBadge", typeof(RectTransform));
        badge.layer = gameObject.layer;
        badge.transform.SetParent(transform, false);
        badge.AddComponent<LayoutElement>().ignoreLayout = true;
        RectTransform badgeRect = badge.GetComponent<RectTransform>();
        badgeRect.anchorMin = Vector2.one;
        badgeRect.anchorMax = Vector2.one;
        badgeRect.pivot = Vector2.one;
        badgeRect.anchoredPosition = -activityBadgeMargin;
        Image background = badge.AddComponent<Image>();
        background.color = activityBadgeColor;
        background.raycastTarget = false;
        HorizontalLayoutGroup layout = badge.AddComponent<HorizontalLayoutGroup>();
        layout.padding = new RectOffset(10, 10, 4, 4);
        layout.childAlignment = TextAnchor.MiddleCenter;
        layout.childControlWidth = true;
        layout.childControlHeight = true;
        ContentSizeFitter fitter = badge.AddComponent<ContentSizeFitter>();
        fitter.horizontalFit = ContentSizeFitter.FitMode.PreferredSize;
        fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;

        GameObject label = new GameObject("Label", typeof(RectTransform));
        label.layer = gameObject.layer;
        label.transform.SetParent(badge.transform, false);
        TextMeshProUGUI text = label.AddComponent<TextMeshProUGUI>();
        if (commanderLevelText != null) text.font = commanderLevelText.font;
        text.fontSize = activityFontSize;
        text.fontStyle = FontStyles.Bold;
        text.color = activityTextColor;
        text.alignment = TextAlignmentOptions.Center;
        text.textWrappingMode = TextWrappingModes.NoWrap;
        text.raycastTarget = false;

        activityBadge = badge;
        activityText = text;
    }

    public void SetCommander(KingdomCommander commander)
    {
        this.commander = commander;
        backgroundImage.color = UIUtils.GetRarityColor(commander.Rarity);
        commanderLevelText.text = "Lv. " + commander.Level.ToString();

        CommanderConfigResponse config = CommanderManager.Instance.Config;
        commanderStarGroup.SetStars(commander.StarCount, config?.MaxStars ?? 0, config?.PiecesPerStar ?? 0);

        if (commanderImage == null)
        {
            Debug.LogWarning($"[CommanderSelectionCard] No commanderImage assigned on {name}, portrait for '{commander.Name}' cannot be shown.");
            return;
        }

        AddressableLoader.For(gameObject).LoadSprite(commander.SelectionCardKey, (sprite) => {
            commanderImage.sprite = sprite;
            commander.SetCommanderPortrait(sprite);
        }, "selectionCard", PlaceholderPortraitKey);
    }

}