using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class EffectIconView : MonoBehaviour
{
    private static readonly Color ArtBackground = new Color(0.1f, 0.11f, 0.14f, 1f);
    private static readonly Color TimerShade = new Color(0f, 0f, 0f, 0.6f);
    private static readonly Color LabelColor = new Color(0.95f, 0.93f, 0.86f, 1f);
    private static readonly Color StackPlateColor = new Color(0f, 0f, 0f, 0.75f);
    private static Sprite solidSprite;

    private Image frame;
    private Image art;
    private Image timer;
    private TextMeshProUGUI abbreviation;
    private TextMeshProUGUI stacks;
    private GameObject stackPlate;
    private string boundKey;
    private long boundExpiresAt;
    private string loadedIconKey;
    private float totalSeconds;

    public CombatantEffect Effect { get; private set; }

    public static EffectIconView Build(Transform parent, float size, TMP_FontAsset font)
    {
        GameObject root = new GameObject("Effect", typeof(RectTransform));
        root.layer = parent.gameObject.layer;
        root.transform.SetParent(parent, false);
        RectTransform rootRect = root.GetComponent<RectTransform>();
        rootRect.sizeDelta = new Vector2(size, size);
        LayoutElement layout = root.AddComponent<LayoutElement>();
        layout.preferredWidth = size;
        layout.preferredHeight = size;
        layout.flexibleWidth = 0f;
        layout.flexibleHeight = 0f;

        EffectIconView view = root.AddComponent<EffectIconView>();
        view.frame = root.AddComponent<Image>();
        view.frame.raycastTarget = false;

        float inset = Mathf.Max(2f, size * 0.07f);
        view.art = Layer(root.transform, "Art", inset).AddComponent<Image>();
        view.art.raycastTarget = false;
        view.art.preserveAspect = true;

        view.abbreviation = Label(Layer(root.transform, "Abbreviation", inset), font, size * 0.4f, TextAlignmentOptions.Center);

        view.timer = Layer(root.transform, "Timer", inset).AddComponent<Image>();
        view.timer.sprite = SolidSprite();
        view.timer.color = TimerShade;
        view.timer.type = Image.Type.Filled;
        view.timer.fillMethod = Image.FillMethod.Radial360;
        view.timer.fillOrigin = (int)Image.Origin360.Top;
        view.timer.fillClockwise = false;
        view.timer.fillAmount = 0f;
        view.timer.raycastTarget = false;

        view.stackPlate = new GameObject("StackPlate", typeof(RectTransform));
        view.stackPlate.layer = root.layer;
        view.stackPlate.transform.SetParent(root.transform, false);
        RectTransform plateRect = view.stackPlate.GetComponent<RectTransform>();
        plateRect.anchorMin = new Vector2(1f, 0f);
        plateRect.anchorMax = new Vector2(1f, 0f);
        plateRect.pivot = new Vector2(1f, 0f);
        plateRect.anchoredPosition = Vector2.zero;
        plateRect.sizeDelta = new Vector2(size * 0.5f, size * 0.42f);
        Image plate = view.stackPlate.AddComponent<Image>();
        plate.color = StackPlateColor;
        plate.raycastTarget = false;

        view.stacks = Label(Layer(view.stackPlate.transform, "Stacks", 0f), font, size * 0.34f, TextAlignmentOptions.Center);
        view.stacks.fontStyle = FontStyles.Bold;
        view.stackPlate.SetActive(false);
        return view;
    }

    public void Bind(CombatantEffect effect, long nowEpochMs)
    {
        Effect = effect;
        if (effect == null) return;

        frame.color = EffectFormat.KindColor(effect.kind);
        float secondsLeft = effect.SecondsLeft(nowEpochMs);
        if (effect.key != boundKey || effect.expiresAt != boundExpiresAt)
        {
            boundKey = effect.key;
            boundExpiresAt = effect.expiresAt;
            totalSeconds = secondsLeft;
        }

        bool hasIcon = !string.IsNullOrEmpty(effect.iconKey);
        if (hasIcon && effect.iconKey != loadedIconKey)
        {
            loadedIconKey = effect.iconKey;
            art.sprite = null;
            string requested = effect.iconKey;
            AddressableLoader.For(gameObject).LoadSprite(requested, sprite =>
            {
                if (this != null && loadedIconKey == requested) art.sprite = sprite;
            }, "effectIcon");
        }
        else if (!hasIcon)
        {
            loadedIconKey = null;
            art.sprite = null;
        }
        art.color = art.sprite != null ? Color.white : ArtBackground;
        abbreviation.gameObject.SetActive(!hasIcon);
        if (!hasIcon) abbreviation.text = EffectFormat.Abbreviation(effect.name);

        bool stacked = effect.stacks > 1;
        if (stackPlate.activeSelf != stacked) stackPlate.SetActive(stacked);
        string stackText = stacked ? effect.stacks.ToString() : "";
        if (stacks.text != stackText) stacks.text = stackText;

        Tick(nowEpochMs);
    }

    public void Tick(long nowEpochMs)
    {
        if (Effect == null) return;
        if (art.sprite != null && art.color != Color.white) art.color = Color.white;
        if (!Effect.HasTimer || totalSeconds <= 0f)
        {
            timer.fillAmount = 0f;
            return;
        }
        timer.fillAmount = 1f - Mathf.Clamp01(Effect.SecondsLeft(nowEpochMs) / totalSeconds);
    }

    private static Sprite SolidSprite()
    {
        if (solidSprite != null) return solidSprite;
        Texture2D texture = Texture2D.whiteTexture;
        solidSprite = Sprite.Create(texture, new Rect(0f, 0f, texture.width, texture.height), new Vector2(0.5f, 0.5f));
        solidSprite.name = "EffectTimerSolid";
        return solidSprite;
    }

    private static GameObject Layer(Transform parent, string name, float inset)
    {
        GameObject layer = new GameObject(name, typeof(RectTransform));
        layer.layer = parent.gameObject.layer;
        layer.transform.SetParent(parent, false);
        RectTransform rect = layer.GetComponent<RectTransform>();
        rect.anchorMin = Vector2.zero;
        rect.anchorMax = Vector2.one;
        rect.offsetMin = new Vector2(inset, inset);
        rect.offsetMax = new Vector2(-inset, -inset);
        return layer;
    }

    private static TextMeshProUGUI Label(GameObject host, TMP_FontAsset font, float fontSize, TextAlignmentOptions alignment)
    {
        TextMeshProUGUI label = host.AddComponent<TextMeshProUGUI>();
        label.font = font != null ? font : TMP_Settings.defaultFontAsset;
        label.fontSize = fontSize;
        label.alignment = alignment;
        label.color = LabelColor;
        label.textWrappingMode = TextWrappingModes.NoWrap;
        label.overflowMode = TextOverflowModes.Overflow;
        label.raycastTarget = false;
        return label;
    }
}
