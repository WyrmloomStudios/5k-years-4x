using TMPro;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

public static class UiBuild
{
    public const string RoundedSpritePath = "Assets/UI/Basic/squareRounded.png";
    public const float CornerRadiusPixels = 14f;

    public static readonly Color Panel = new Color(0.106f, 0.125f, 0.161f, 1f);
    public static readonly Color Raised = new Color(0.137f, 0.165f, 0.208f, 1f);
    public static readonly Color Inset = new Color(0.059f, 0.071f, 0.09f, 1f);
    public static readonly Color Edge = new Color(0.227f, 0.259f, 0.314f, 1f);
    public static readonly Color Bronze = new Color(0.776f, 0.565f, 0.247f, 1f);
    public static readonly Color Danger = new Color(0.85f, 0.33f, 0.31f, 1f);
    public static readonly Color Parchment = new Color(0.925f, 0.894f, 0.824f, 1f);
    public static readonly Color Muted = new Color(0.604f, 0.639f, 0.698f, 1f);
    public static readonly Color OnBronze = new Color(0.1f, 0.07f, 0.03f, 1f);

    public static Sprite Rounded => AssetDatabase.LoadAssetAtPath<Sprite>(RoundedSpritePath);
    public static TMP_FontAsset Font => TMP_Settings.defaultFontAsset;

    public static GameObject Node(GameObject parent, string name)
    {
        GameObject node = new GameObject(name, typeof(RectTransform));
        node.layer = parent.layer;
        node.transform.SetParent(parent.transform, false);
        return node;
    }

    public static GameObject Node(Transform parent, string name) => Node(parent.gameObject, name);

    public static RectTransform Stretch(GameObject node, float left = 0f, float bottom = 0f, float right = 0f, float top = 0f)
    {
        RectTransform rect = node.GetComponent<RectTransform>();
        rect.anchorMin = Vector2.zero;
        rect.anchorMax = Vector2.one;
        rect.offsetMin = new Vector2(left, bottom);
        rect.offsetMax = new Vector2(-right, -top);
        return rect;
    }

    public static Image Background(GameObject node, Color color, bool rounded = true)
    {
        Image image = node.GetComponent<Image>() ?? node.AddComponent<Image>();
        image.sprite = rounded ? Rounded : null;
        image.type = Image.Type.Sliced;
        image.color = color;
        ApplyCornerRadius(image);
        return image;
    }

    public static void ApplyCornerRadius(Image image)
    {
        if (image == null || image.sprite == null || image.type != Image.Type.Sliced) return;
        float border = image.sprite.border.x;
        image.pixelsPerUnitMultiplier = border > 0f ? border / CornerRadiusPixels : 1f;
    }

    public static int ApplyCornerRadius(GameObject root)
    {
        Sprite rounded = Rounded;
        int touched = 0;
        foreach (Image image in root.GetComponentsInChildren<Image>(true))
        {
            if (image.sprite != rounded || image.type != Image.Type.Sliced) continue;
            ApplyCornerRadius(image);
            touched++;
        }
        return touched;
    }

    public static LayoutElement Size(GameObject node, float preferredWidth = -1f, float preferredHeight = -1f, float flexibleWidth = -1f, float flexibleHeight = -1f)
    {
        LayoutElement element = node.GetComponent<LayoutElement>() ?? node.AddComponent<LayoutElement>();
        element.preferredWidth = preferredWidth;
        element.preferredHeight = preferredHeight;
        element.flexibleWidth = flexibleWidth;
        element.flexibleHeight = flexibleHeight;
        return element;
    }

    public static VerticalLayoutGroup Column(GameObject node, float spacing = 8f, int padding = 12, bool expandChildren = true)
    {
        VerticalLayoutGroup group = node.GetComponent<VerticalLayoutGroup>() ?? node.AddComponent<VerticalLayoutGroup>();
        group.spacing = spacing;
        group.padding = new RectOffset(padding, padding, padding, padding);
        group.childAlignment = TextAnchor.UpperLeft;
        group.childControlWidth = true;
        group.childControlHeight = true;
        group.childForceExpandWidth = expandChildren;
        group.childForceExpandHeight = false;
        return group;
    }

    public static HorizontalLayoutGroup Row(GameObject node, float spacing = 8f, int padding = 0)
    {
        HorizontalLayoutGroup group = node.GetComponent<HorizontalLayoutGroup>() ?? node.AddComponent<HorizontalLayoutGroup>();
        group.spacing = spacing;
        group.padding = new RectOffset(padding, padding, padding, padding);
        group.childAlignment = TextAnchor.MiddleLeft;
        group.childControlWidth = true;
        group.childControlHeight = true;
        group.childForceExpandWidth = false;
        group.childForceExpandHeight = true;
        return group;
    }

    public static ContentSizeFitter FitHeight(GameObject node)
    {
        ContentSizeFitter fitter = node.GetComponent<ContentSizeFitter>() ?? node.AddComponent<ContentSizeFitter>();
        fitter.horizontalFit = ContentSizeFitter.FitMode.Unconstrained;
        fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        return fitter;
    }

    public static TextMeshProUGUI Text(GameObject parent, string name, string text, float size, Color color, TextAlignmentOptions alignment = TextAlignmentOptions.MidlineLeft)
    {
        GameObject node = Node(parent, name);
        TextMeshProUGUI label = node.AddComponent<TextMeshProUGUI>();
        label.font = Font;
        label.text = text;
        label.fontSize = size;
        label.color = color;
        label.alignment = alignment;
        label.textWrappingMode = TextWrappingModes.NoWrap;
        label.overflowMode = TextOverflowModes.Ellipsis;
        label.raycastTarget = false;
        return label;
    }

    public static Button Button(GameObject parent, string name, string label, Color fill, Color textColor, float width = 140f, float height = 48f)
    {
        GameObject node = Node(parent, name);
        Image image = Background(node, fill);
        Button button = node.AddComponent<Button>();
        button.targetGraphic = image;
        Size(node, width, height);
        TextMeshProUGUI text = Text(node, "Label", label, 22f, textColor, TextAlignmentOptions.Center);
        text.fontStyle = FontStyles.Bold;
        Stretch(text.gameObject, 8f, 4f, 8f, 4f);
        return button;
    }

    public static TMP_InputField InputField(GameObject parent, string name, string placeholder, float height = 48f)
    {
        GameObject node = Node(parent, name);
        Image image = Background(node, Inset);
        Size(node, -1f, height, 1f);

        GameObject area = Node(node, "Text Area");
        Stretch(area, 12f, 6f, 12f, 6f);
        area.AddComponent<RectMask2D>();

        TextMeshProUGUI hint = Text(area, "Placeholder", placeholder, 22f, Muted);
        hint.fontStyle = FontStyles.Italic;
        Stretch(hint.gameObject);

        TextMeshProUGUI text = Text(area, "Text", "", 22f, Parchment);
        Stretch(text.gameObject);

        TMP_InputField field = node.AddComponent<TMP_InputField>();
        field.targetGraphic = image;
        field.textViewport = area.GetComponent<RectTransform>();
        field.textComponent = text;
        field.placeholder = hint;
        field.fontAsset = Font;
        field.pointSize = 22f;
        return field;
    }

    public static Transform ScrollList(GameObject parent, string name, float height, float rowSpacing = 6f)
    {
        GameObject node = Node(parent, name);
        Background(node, Inset);
        Size(node, -1f, height, 1f, height <= 0f ? 1f : -1f);
        ScrollRect scroll = node.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 30f;

        GameObject viewport = Node(node, "Viewport");
        Stretch(viewport, 6f, 6f, 6f, 6f);
        Image mask = viewport.AddComponent<Image>();
        mask.color = Color.white;
        viewport.AddComponent<Mask>().showMaskGraphic = false;

        GameObject content = Node(viewport, "Content");
        RectTransform contentRect = content.GetComponent<RectTransform>();
        contentRect.anchorMin = new Vector2(0f, 1f);
        contentRect.anchorMax = new Vector2(1f, 1f);
        contentRect.pivot = new Vector2(0.5f, 1f);
        contentRect.offsetMin = Vector2.zero;
        contentRect.offsetMax = Vector2.zero;
        Column(content, rowSpacing, 4);
        FitHeight(content);

        scroll.viewport = viewport.GetComponent<RectTransform>();
        scroll.content = contentRect;
        return content.transform;
    }

    public static void SetArray<TObject>(Object target, string field, TObject[] values) where TObject : Object
    {
        SerializedObject serialized = new SerializedObject(target);
        SerializedProperty property = serialized.FindProperty(field);
        if (property == null)
        {
            Debug.LogWarning($"[UiBuild] {target.GetType().Name} has no field '{field}'.");
            return;
        }
        property.arraySize = values.Length;
        for (int index = 0; index < values.Length; index++)
            property.GetArrayElementAtIndex(index).objectReferenceValue = values[index];
        serialized.ApplyModifiedPropertiesWithoutUndo();
    }

    public static void Set(Object target, string field, Object value)
    {
        SerializedObject serialized = new SerializedObject(target);
        SerializedProperty property = serialized.FindProperty(field);
        if (property == null)
        {
            Debug.LogWarning($"[UiBuild] {target.GetType().Name} has no field '{field}'.");
            return;
        }
        property.objectReferenceValue = value;
        serialized.ApplyModifiedPropertiesWithoutUndo();
    }
}
