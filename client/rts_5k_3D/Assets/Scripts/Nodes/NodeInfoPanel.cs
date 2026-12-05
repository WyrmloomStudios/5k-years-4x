using UnityEngine;
using UnityEngine.UIElements;

[RequireComponent(typeof(UIDocument))]
public class NodeInfoPanel : MonoBehaviour
{
    private UIDocument document;
    private VisualElement panel;
    private Label nameLabel;
    private Label tierLabel;
    private Label coordsLabel;
    private Label remainingLabel;
    private Label gatherRateLabel;
    private Label occupantLabel;

    private NodeData data;
    private string occupantText;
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
        tierLabel = panel.Q<Label>("tier");
        coordsLabel = panel.Q<Label>("coords");
        remainingLabel = panel.Q<Label>("remaining");
        gatherRateLabel = panel.Q<Label>("gather-rate");
        occupantLabel = panel.Q<Label>("occupant");
        foreach (Label label in new[] { nameLabel, tierLabel, coordsLabel, remainingLabel, gatherRateLabel, occupantLabel })
        {
            if (label != null) label.enableRichText = false;
        }
    }

    public void Show(NodeData nodeData, string occupant)
    {
        data = nodeData;
        occupantText = occupant;
        shown = true;
        if (panel == null || panel.panel == null) Bind();
        Apply();
    }

    public void Hide()
    {
        shown = false;
        if (panel != null) panel.style.display = DisplayStyle.None;
    }

    public void SetResource(NodeResourceData resource)
    {
        if (data != null) data.data = resource;
        ApplyResource(resource);
    }

    public void SetOccupant(string occupant)
    {
        occupantText = occupant;
        if (occupantLabel != null) occupantLabel.text = occupant ?? string.Empty;
    }

    private void Apply()
    {
        if (panel == null) return;
        panel.style.display = shown ? DisplayStyle.Flex : DisplayStyle.None;
        if (!shown || data == null) return;

        if (nameLabel != null) nameLabel.text = data.name ?? string.Empty;
        if (tierLabel != null) tierLabel.text = $"Lv. {data.tier}";
        if (coordsLabel != null) coordsLabel.text = $"X: {data.mapX}  Y: {data.mapY}";
        ApplyResource(data.data);
        if (occupantLabel != null) occupantLabel.text = occupantText ?? string.Empty;
    }

    private void ApplyResource(NodeResourceData resource)
    {
        if (resource == null) return;
        if (data != null && data.category == NodeMarker.WildCategory)
        {
            if (remainingLabel != null) remainingLabel.text = $"{resource.remainingCharges} / {resource.charges} left";
            if (gatherRateLabel != null) gatherRateLabel.text = $"{resource.verb} · {resource.gatherSeconds:0}s each";
            return;
        }
        if (remainingLabel != null) remainingLabel.text = $"{resource.remainingAmount:N0} / {resource.totalAmount:N0}";
        if (gatherRateLabel != null) gatherRateLabel.text = $"{resource.gatherRate:N0}";
    }
}
