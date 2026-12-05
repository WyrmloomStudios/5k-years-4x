using UnityEngine;
using UnityEngine.UIElements;

[RequireComponent(typeof(UIDocument))]
public class KingdomNameplate : MonoBehaviour
{
    private UIDocument document;
    private VisualElement plate;
    private VisualElement levelBadge;
    private Label levelLabel;
    private Label tagLabel;
    private Label nameLabel;

    private string playerName;
    private string allianceTag;
    private int level;
    private bool isOwn;
    private bool hasContent;

    private void Awake()
    {
        document = GetComponent<UIDocument>();
    }

    private void OnEnable()
    {
        Bind();
        if (hasContent) Apply();
    }

    private void Bind()
    {
        VisualElement root = document.rootVisualElement;
        plate = root?.Q<VisualElement>("plate");
        if (plate == null) return;
        root.pickingMode = PickingMode.Ignore;
        root.Query<VisualElement>().ForEach(element => element.pickingMode = PickingMode.Ignore);
        levelBadge = plate.Q<VisualElement>("level");
        levelLabel = plate.Q<Label>("level-text");
        tagLabel = plate.Q<Label>("tag");
        nameLabel = plate.Q<Label>("name");
        foreach (Label label in new[] { levelLabel, tagLabel, nameLabel })
        {
            if (label != null) label.enableRichText = false;
        }
    }

    public void Show(string playerName, string allianceTag, int level, bool isOwn)
    {
        this.playerName = playerName;
        this.allianceTag = allianceTag;
        this.level = level;
        this.isOwn = isOwn;
        hasContent = true;
        if (plate == null || plate.panel == null) Bind();
        if (plate != null) Apply();
    }

    private void Apply()
    {
        plate.EnableInClassList("own", isOwn);

        bool hasTag = !string.IsNullOrEmpty(allianceTag);
        if (tagLabel != null)
        {
            tagLabel.text = hasTag ? $"[{allianceTag}]" : string.Empty;
            tagLabel.style.display = hasTag ? DisplayStyle.Flex : DisplayStyle.None;
        }
        if (nameLabel != null) nameLabel.text = playerName ?? string.Empty;

        if (levelLabel != null) levelLabel.text = level.ToString();
        if (levelBadge != null) levelBadge.style.display = level > 0 ? DisplayStyle.Flex : DisplayStyle.None;
    }
}
