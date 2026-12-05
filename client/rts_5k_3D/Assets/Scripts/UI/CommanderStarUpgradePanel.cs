using System;
using Cysharp.Threading.Tasks;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class CommanderStarUpgradePanel : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private GameObject root;
    [SerializeField] private Button upgradeButton;
    [SerializeField] private TextMeshProUGUI costText;
    [SerializeField] private TextMeshProUGUI boostText;
    [SerializeField] private Image medalIcon;
    [SerializeField] private TextMeshProUGUI errorText;

    [Header("Upgrade Preview")]
    [Tooltip("Rows are spawned here, one per stat. Optional.")]
    [SerializeField] private Transform previewContainer;
    [Tooltip("Needs TMP children named \"Label\" and \"Value\" (e.g. StatLabelGroup).")]
    [SerializeField] private GameObject previewRowPrefab;
    [Tooltip("Fallback when no row prefab is set: one line per stat. Optional.")]
    [SerializeField] private TextMeshProUGUI previewText;
    [Tooltip("Swap for \" -> \" if the font asset lacks the arrow glyph.")]
    [SerializeField] private string previewArrow = " \u2192 ";

    [Header("Colors")]
    [SerializeField] private Color affordableColor = Color.white;
    [SerializeField] private Color shortColor = new Color(0.9f, 0.3f, 0.3f);

    private string commanderId;
    private string kingdomCommanderId;
    private CommanderMedalCosts cost;
    private bool isSubmitting;
    private int requestVersion;

    private GameObject Root => root != null ? root : gameObject;

    private void Awake()
    {
        if (upgradeButton != null) upgradeButton.onClick.AddListener(OnUpgradeClicked);
    }

    private void OnEnable()
    {
        Inventory.OnInventoryChanged += OnInventoryChanged;
    }

    private void OnDisable()
    {
        Inventory.OnInventoryChanged -= OnInventoryChanged;
    }

    private void OnInventoryChanged()
    {
        if (isSubmitting || string.IsNullOrEmpty(commanderId)) return;
        if (!Root.activeInHierarchy) return;
        requestVersion++;
        LoadCost(commanderId, requestVersion).Forget();
    }

    public void Show(CommanderDetailPageData commander)
    {
        requestVersion++;
        commanderId = commander?.CommanderId;
        kingdomCommanderId = commander?.Id;
        cost = null;
        ShowError(null);

        if (commander == null || string.IsNullOrEmpty(kingdomCommanderId))
        {
            Root.SetActive(false);
            return;
        }

        Root.SetActive(true);
        RenderLoading();
        LoadCost(commanderId, requestVersion).Forget();
    }

    private async UniTaskVoid LoadCost(string id, int version)
    {
        try
        {
            CommanderMedalCosts result = await CommanderManager.Instance.GetMedalCosts(id);
            if (this == null || version != requestVersion) return;

            cost = result;
            Render();
        }
        catch (Exception exception)
        {
            if (this == null || version != requestVersion) return;
            Debug.LogError($"[CommanderStarUpgradePanel] Cost lookup failed for {id}: {exception}");
            RenderUnavailable("Could not load the star cost.");
        }
    }

    private static readonly string[] PreviewStats = { "strength", "dexterity", "intelligence", "leadership", "siege" };

    private void RenderPreview(CommanderMedalCosts costs)
    {
        if (previewContainer != null)
        {
            for (int i = previewContainer.childCount - 1; i >= 0; i--)
            {
                Transform child = previewContainer.GetChild(i);
                child.SetParent(null, false);
                Destroy(child.gameObject);
            }
        }
        if (previewText != null) previewText.text = "";

        var preview = costs?.StarPreview;
        if (preview == null) return;

        var lines = new System.Text.StringBuilder();
        foreach (string stat in PreviewStats)
        {
            if (!preview.TryGetValue(stat, out StatPreview values)) continue;
            string label = UIUtils.Capitalize(stat);
            string value = $"{values.Current}{previewArrow}{values.Next}";

            if (previewContainer != null && previewRowPrefab != null)
            {
                GameObject row = Instantiate(previewRowPrefab, previewContainer);
                SetChildText(row, "Label", label);
                SetChildText(row, "Value", value);
            }
            else
            {
                lines.AppendLine($"{label}  {value}");
            }
        }

        if (previewText != null) previewText.text = lines.ToString().TrimEnd();
    }

    private static void SetChildText(GameObject row, string childName, string text)
    {
        Transform child = row.transform.Find(childName);
        TextMeshProUGUI label = child != null ? child.GetComponent<TextMeshProUGUI>() : null;
        if (label != null) label.text = text;
    }

    private void RenderLoading()
    {
        RenderPreview(null);
        if (costText != null) costText.text = "…";
        if (boostText != null) boostText.text = "";
        if (upgradeButton != null) upgradeButton.interactable = false;
    }

    private void RenderUnavailable(string message)
    {
        RenderPreview(null);
        if (costText != null) costText.text = "";
        if (boostText != null) boostText.text = "";
        if (upgradeButton != null) upgradeButton.interactable = false;
        ShowError(message);
    }

    private void Render()
    {
        if (cost == null || !cost.HasMedal || cost.Medal == null)
        {
            RenderUnavailable("This commander can't be starred with medals.");
            return;
        }

        CommanderMedal medal = cost.Medal;
        LoadMedalIcon(medal.IconKey);
        RenderPreview(cost);
        if (boostText != null) boostText.text = BoostLabel(cost.StarCount);

        if (cost.IsMaxStars)
        {
            if (costText != null)
            {
                costText.text = "MAX";
                costText.color = affordableColor;
            }
            if (upgradeButton != null) upgradeButton.interactable = false;
            return;
        }

        int next = medal.NextStarPieceCost ?? 0;
        if (costText != null)
        {
            costText.text = $"{UIUtils.FormatNumberComma(medal.Owned)} / {UIUtils.FormatNumberComma(next)}";
            costText.color = cost.CanAffordStar ? affordableColor : shortColor;
        }
        if (upgradeButton != null) upgradeButton.interactable = cost.CanAffordStar && !isSubmitting;
    }

    private static string BoostLabel(int starCount)
    {
        int perPiece = CommanderManager.Instance.Config?.StatBonusPerStarPiece ?? 0;
        return $"+{perPiece * starCount} all stats";
    }

    private void LoadMedalIcon(string iconKey)
    {
        if (medalIcon == null || string.IsNullOrEmpty(iconKey)) return;
        AddressableLoader.For(gameObject).LoadSprite(iconKey, sprite =>
        {
            if (medalIcon != null) medalIcon.sprite = sprite;
        }, "medalIcon");
    }

    private async void OnUpgradeClicked()
    {
        if (isSubmitting || cost == null || !cost.CanAffordStar || string.IsNullOrEmpty(kingdomCommanderId)) return;

        string id = commanderId;
        SetSubmitting(true);
        ShowError(null);

        try
        {
            await CommanderManager.Instance.UpgradeStar(kingdomCommanderId);
        }
        catch (ApiException exception)
        {
            if (this == null) return;
            ShowError(DescribeError(exception));
            if (id == commanderId) LoadCost(id, requestVersion).Forget();
        }
        catch (Exception exception)
        {
            if (this == null) return;
            Debug.LogError($"[CommanderStarUpgradePanel] Upgrade failed for {id}: {exception}");
            ShowError("Could not reach the server. Try again.");
        }
        finally
        {
            if (this != null) SetSubmitting(false);
        }
    }

    private static string DescribeError(ApiException error)
    {
        switch (error.ErrorCode)
        {
            case "NOT_ENOUGH_MEDALS": return "Not enough medals.";
            case "MAX_STARS": return "This commander is already at max stars.";
            case "COMMANDER_NOT_UPGRADABLE": return "This commander can't be starred with medals.";
            default: return "Could not upgrade the commander. Try again.";
        }
    }

    private void SetSubmitting(bool submitting)
    {
        isSubmitting = submitting;
        if (upgradeButton != null) upgradeButton.interactable = !submitting && cost != null && cost.CanAffordStar;
    }

    private void ShowError(string message)
    {
        if (errorText == null) return;
        errorText.gameObject.SetActive(!string.IsNullOrEmpty(message));
        errorText.text = message ?? "";
    }
}
