using UnityEngine;
using UnityEngine.UIElements;

[RequireComponent(typeof(UIDocument))]
public class AllianceBuildingNameplate : MonoBehaviour
{
    private UIDocument document;
    private VisualElement plate;
    private VisualElement fill;
    private Label tagLabel;
    private Label titleLabel;
    private Label garrisonLabel;

    private string allianceTag;
    private string title;
    private bool isOwn;
    private bool isBuilt;
    private float progress01;
    private int garrisonTroops;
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
        fill = plate.Q<VisualElement>("fill");
        tagLabel = plate.Q<Label>("tag");
        titleLabel = plate.Q<Label>("title");
        garrisonLabel = plate.Q<Label>("garrison");
        foreach (Label label in new[] { tagLabel, titleLabel, garrisonLabel })
        {
            if (label != null) label.enableRichText = false;
        }
    }

    public void Show(string allianceTag, string title, bool isOwn, bool isBuilt, float progress01, int garrisonTroops)
    {
        this.allianceTag = allianceTag;
        this.title = title;
        this.isOwn = isOwn;
        this.isBuilt = isBuilt;
        this.progress01 = progress01;
        this.garrisonTroops = garrisonTroops;
        hasContent = true;
        if (plate == null || plate.panel == null) Bind();
        if (plate != null) Apply();
    }

    public void SetProgress(float progress01, bool isBuilt)
    {
        this.progress01 = progress01;
        this.isBuilt = isBuilt;
        if (plate == null) return;
        plate.EnableInClassList("built", isBuilt);
        if (fill != null) fill.style.width = Length.Percent(Mathf.Clamp01(progress01) * 100f);
    }

    private void Apply()
    {
        plate.EnableInClassList("own", isOwn);
        plate.EnableInClassList("built", isBuilt);

        bool hasTag = !string.IsNullOrEmpty(allianceTag);
        if (tagLabel != null)
        {
            tagLabel.text = hasTag ? $"[{allianceTag}]" : string.Empty;
            tagLabel.style.display = hasTag ? DisplayStyle.Flex : DisplayStyle.None;
        }
        if (titleLabel != null) titleLabel.text = string.IsNullOrEmpty(title) ? "Alliance Flag" : title;
        if (fill != null) fill.style.width = Length.Percent(Mathf.Clamp01(progress01) * 100f);
        if (garrisonLabel != null) garrisonLabel.text = garrisonTroops == 1 ? "1 troop" : $"{garrisonTroops:N0} troops";
    }
}
