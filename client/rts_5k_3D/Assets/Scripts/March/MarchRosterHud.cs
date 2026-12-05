using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class MarchRosterHud : MonoBehaviour
{
    public static MarchRosterHud Instance { get; private set; }

    [SerializeField] private float avatarSize = 104f;
    [SerializeField] private float avatarGap = 16f;
    [SerializeField] private float edgeMargin = 24f;
    [SerializeField] private float ringWidth = 6f;
    [SerializeField] private float pipSize = 26f;
    [SerializeField] private Color ringColor = new Color(0.776f, 0.565f, 0.247f, 1f);
    [SerializeField] private Color backingColor = new Color(0.106f, 0.125f, 0.161f, 0.95f);
    [SerializeField] private Color movingColor = new Color(0.45f, 0.82f, 0.45f, 1f);
    [SerializeField] private Color gatheringColor = new Color(0.95f, 0.75f, 0.3f, 1f);
    [SerializeField] private Color battlingColor = new Color(0.92f, 0.36f, 0.32f, 1f);
    [SerializeField] private Color returningColor = new Color(0.4f, 0.65f, 0.95f, 1f);
    [SerializeField] private Color holdingColor = new Color(0.7f, 0.7f, 0.72f, 1f);

    private static Sprite circleSprite;

    private readonly List<MarchAvatar> avatars = new List<MarchAvatar>();
    private RectTransform column;
    private bool subscribed;

    public static void EnsureExists()
    {
        if (Instance != null) return;
        Transform parent = UIUtils.ScreenHudParent();
        if (parent == null) return;
        GameObject host = new GameObject("MarchRosterHud", typeof(RectTransform));
        host.layer = parent.gameObject.layer;
        host.transform.SetParent(parent, false);
        RectTransform hostRect = (RectTransform)host.transform;
        hostRect.anchorMin = Vector2.zero;
        hostRect.anchorMax = Vector2.one;
        hostRect.offsetMin = Vector2.zero;
        hostRect.offsetMax = Vector2.zero;
        host.AddComponent<MarchRosterHud>();
    }

    private void Awake()
    {
        Instance = this;
        BuildColumn();
    }

    private void OnEnable() => TrySubscribe();

    private void Start() => TrySubscribe();

    private void OnDisable()
    {
        if (subscribed && MarchManager.Instance != null) MarchManager.Instance.OwnMarchesChanged -= Rebuild;
        subscribed = false;
    }

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    private void TrySubscribe()
    {
        if (subscribed || MarchManager.Instance == null) return;
        MarchManager.Instance.OwnMarchesChanged += Rebuild;
        subscribed = true;
        Rebuild();
    }

    private void Rebuild()
    {
        if (column == null || MarchManager.Instance == null) return;
        List<MarchData> marches = new List<MarchData>(MarchManager.Instance.OwnMarches);
        while (avatars.Count < marches.Count) avatars.Add(BuildAvatar());
        for (int index = 0; index < avatars.Count; index++)
        {
            bool active = index < marches.Count;
            if (avatars[index].gameObject.activeSelf != active) avatars[index].gameObject.SetActive(active);
            if (active) avatars[index].Bind(marches[index], StatusColor(marches[index].status));
        }
    }

    private Color StatusColor(string status)
    {
        return status switch
        {
            "gathering" => gatheringColor,
            "battling" => battlingColor,
            "returning" => returningColor,
            "holding" or "garrisoned" => holdingColor,
            _ => movingColor,
        };
    }

    private void BuildColumn()
    {
        GameObject columnObject = new GameObject("Avatars", typeof(RectTransform));
        columnObject.layer = gameObject.layer;
        columnObject.transform.SetParent(transform, false);
        column = (RectTransform)columnObject.transform;
        column.anchorMin = column.anchorMax = new Vector2(1f, 0.5f);
        column.pivot = new Vector2(1f, 0.5f);
        column.anchoredPosition = new Vector2(-edgeMargin, 0f);
        column.sizeDelta = new Vector2(avatarSize, 0f);
        VerticalLayoutGroup layout = columnObject.AddComponent<VerticalLayoutGroup>();
        layout.spacing = avatarGap;
        layout.childAlignment = TextAnchor.MiddleCenter;
        layout.childControlWidth = false;
        layout.childControlHeight = false;
        layout.childForceExpandWidth = false;
        layout.childForceExpandHeight = false;
        ContentSizeFitter fitter = columnObject.AddComponent<ContentSizeFitter>();
        fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
    }

    private MarchAvatar BuildAvatar()
    {
        GameObject avatarObject = new GameObject("MarchAvatar", typeof(RectTransform));
        avatarObject.layer = gameObject.layer;
        avatarObject.transform.SetParent(column, false);
        RectTransform avatarRect = (RectTransform)avatarObject.transform;
        avatarRect.sizeDelta = new Vector2(avatarSize, avatarSize);

        Image ring = avatarObject.AddComponent<Image>();
        ring.sprite = CircleSprite();
        ring.color = ringColor;

        Image backing = CreateCircle("Backing", avatarRect, ringWidth, backingColor);
        Mask mask = backing.gameObject.AddComponent<Mask>();
        mask.showMaskGraphic = true;

        Image portrait = CreateCircle("Portrait", backing.rectTransform, 0f, Color.white);
        portrait.sprite = null;
        portrait.preserveAspect = true;
        portrait.raycastTarget = false;

        Image pip = CreateCircle("Status", avatarRect, 0f, movingColor);
        RectTransform pipRect = pip.rectTransform;
        pipRect.anchorMin = pipRect.anchorMax = new Vector2(1f, 0f);
        pipRect.pivot = new Vector2(1f, 0f);
        pipRect.anchoredPosition = Vector2.zero;
        pipRect.sizeDelta = new Vector2(pipSize, pipSize);
        pip.raycastTarget = false;

        MarchAvatar avatar = avatarObject.AddComponent<MarchAvatar>();
        avatar.Init(portrait, pip);
        return avatar;
    }

    private Image CreateCircle(string objectName, RectTransform parent, float inset, Color color)
    {
        GameObject circleObject = new GameObject(objectName, typeof(RectTransform));
        circleObject.layer = gameObject.layer;
        circleObject.transform.SetParent(parent, false);
        RectTransform rect = (RectTransform)circleObject.transform;
        rect.anchorMin = Vector2.zero;
        rect.anchorMax = Vector2.one;
        rect.offsetMin = new Vector2(inset, inset);
        rect.offsetMax = new Vector2(-inset, -inset);
        Image image = circleObject.AddComponent<Image>();
        image.sprite = CircleSprite();
        image.color = color;
        return image;
    }

    private static Sprite CircleSprite()
    {
        if (circleSprite != null) return circleSprite;
        const int size = 128;
        Texture2D texture = new Texture2D(size, size, TextureFormat.RGBA32, false);
        texture.wrapMode = TextureWrapMode.Clamp;
        float radius = size / 2f;
        Color32[] pixels = new Color32[size * size];
        for (int y = 0; y < size; y++)
        {
            for (int x = 0; x < size; x++)
            {
                float distance = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(radius, radius));
                byte alpha = (byte)(Mathf.Clamp01(radius - distance) * 255f);
                pixels[y * size + x] = new Color32(255, 255, 255, alpha);
            }
        }
        texture.SetPixels32(pixels);
        texture.Apply();
        circleSprite = Sprite.Create(texture, new Rect(0f, 0f, size, size), new Vector2(0.5f, 0.5f), 100f);
        return circleSprite;
    }
}
