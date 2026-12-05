using UnityEngine;
using UnityEngine.UIElements;

[RequireComponent(typeof(UIDocument))]
public class KingdomInfoPanel : MonoBehaviour
{
    private UIDocument document;
    private VisualElement panel;
    private Label nameLabel;
    private Label playerLabel;
    private Label coordsLabel;
    private Label castleLabel;
    private Label powerLabel;
    private Label killsLabel;
    private Label deathsLabel;
    private Label relationLabel;

    private KingdomData data;
    private bool isOwn;
    private bool shown;

    private void Awake()
    {
        document = GetComponent<UIDocument>();
    }

    private void OnEnable()
    {
        Bind();
        Apply();
    }

    private void Bind()
    {
        VisualElement root = document.rootVisualElement;
        panel = root?.Q<VisualElement>("panel");
        if (panel == null) return;
        root.pickingMode = PickingMode.Ignore;
        root.Query<VisualElement>().ForEach(element => element.pickingMode = PickingMode.Ignore);
        nameLabel = panel.Q<Label>("name");
        playerLabel = panel.Q<Label>("player");
        coordsLabel = panel.Q<Label>("coords");
        castleLabel = panel.Q<Label>("castle");
        powerLabel = panel.Q<Label>("power");
        killsLabel = panel.Q<Label>("kills");
        deathsLabel = panel.Q<Label>("deaths");
        relationLabel = panel.Q<Label>("relation");
        foreach (Label label in new[] { nameLabel, playerLabel, coordsLabel, castleLabel, powerLabel, killsLabel, deathsLabel, relationLabel })
        {
            if (label != null) label.enableRichText = false;
        }
    }

    public void Show(KingdomData kingdomData, bool own)
    {
        data = kingdomData;
        isOwn = own;
        shown = true;
        if (panel == null || panel.panel == null) Bind();
        Apply();
    }

    public void Hide()
    {
        shown = false;
        if (panel != null) panel.style.display = DisplayStyle.None;
    }

    public void SetPower(long totalPower)
    {
        if (data != null) data.totalPower = totalPower;
        if (powerLabel != null) powerLabel.text = totalPower.ToString("N0");
    }

    private void Apply()
    {
        if (panel == null) return;
        panel.style.display = shown ? DisplayStyle.Flex : DisplayStyle.None;
        if (!shown || data == null) return;

        panel.EnableInClassList("own", isOwn);
        if (nameLabel != null) nameLabel.text = data.name ?? string.Empty;
        if (playerLabel != null)
        {
            string tag = string.IsNullOrEmpty(data.allianceTag) ? string.Empty : $"[{data.allianceTag}] ";
            playerLabel.text = $"{tag}{data.playerUsername}";
        }
        if (coordsLabel != null) coordsLabel.text = $"X: {data.mapX}  Y: {data.mapY}";
        if (castleLabel != null) castleLabel.text = $"Lv. {data.castleLevel}";
        if (powerLabel != null) powerLabel.text = data.totalPower.ToString("N0");
        if (killsLabel != null) killsLabel.text = data.kills.ToString("N0");
        if (deathsLabel != null) deathsLabel.text = data.deaths.ToString("N0");

        if (relationLabel != null)
        {
            bool allied = SelectionRing.IsOwnAllianceTag(data.allianceTag);
            relationLabel.text = isOwn ? "Your kingdom" : allied ? "Allied kingdom" : "Not allied";
            relationLabel.EnableInClassList("friendly", isOwn || allied);
            relationLabel.EnableInClassList("hostile", !isOwn && !allied);
        }
    }
}
