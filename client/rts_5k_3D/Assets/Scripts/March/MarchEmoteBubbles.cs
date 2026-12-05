using System.Collections.Generic;
using TMPro;
using UnityEngine;

public class MarchEmoteBubbles : MonoBehaviour
{
    public static MarchEmoteBubbles Instance { get; private set; }

    [SerializeField] private RectTransform bubbleTemplate;
    [SerializeField] private float lifetimeSeconds = 3f;
    [SerializeField] private float popSeconds = 0.15f;
    [SerializeField] private float fadeSeconds = 0.4f;
    [SerializeField] private float worldHeight = 2.5f;
    [SerializeField] private Vector2 screenOffset = new Vector2(0f, 40f);

    private sealed class ActiveBubble
    {
        public MarchMarker Marker;
        public RectTransform Rect;
        public CanvasGroup Group;
        public TextMeshProUGUI Label;
        public float ShownAt;
    }

    private readonly Dictionary<string, ActiveBubble> activeByMarchId = new Dictionary<string, ActiveBubble>();
    private readonly Stack<ActiveBubble> pool = new Stack<ActiveBubble>();
    private readonly List<string> expired = new List<string>();
    private RectTransform rootRect;
    private Canvas canvas;
    private Camera worldCamera;

    private void Awake()
    {
        Instance = this;
        rootRect = (RectTransform)transform;
        Canvas parentCanvas = GetComponentInParent<Canvas>();
        canvas = parentCanvas != null ? parentCanvas.rootCanvas : null;
        bubbleTemplate.gameObject.SetActive(false);
    }

    private void OnEnable() => Canvas.willRenderCanvases += PositionBeforeRender;

    private void OnDisable() => Canvas.willRenderCanvases -= PositionBeforeRender;

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    public void Show(string marchId, string emote)
    {
        if (string.IsNullOrEmpty(marchId) || MarchManager.Instance == null) return;
        if (!MarchManager.Instance.TryGetMarch(marchId, out MarchMarker marker) || marker == null) return;
        if (!activeByMarchId.TryGetValue(marchId, out ActiveBubble bubble))
        {
            bubble = Rent();
            activeByMarchId[marchId] = bubble;
        }
        bubble.Marker = marker;
        bubble.Label.text = MarchEmotes.Label(emote);
        bubble.ShownAt = Time.unscaledTime;
        bubble.Rect.SetAsLastSibling();
        Place(bubble);
        Animate(bubble, 0f);
    }

    private void PositionBeforeRender()
    {
        if (this == null || activeByMarchId.Count == 0) return;
        expired.Clear();
        foreach (KeyValuePair<string, ActiveBubble> entry in activeByMarchId)
        {
            ActiveBubble bubble = entry.Value;
            float age = Time.unscaledTime - bubble.ShownAt;
            if (bubble.Marker == null || age >= lifetimeSeconds)
            {
                expired.Add(entry.Key);
                continue;
            }
            Place(bubble);
            Animate(bubble, age);
        }
        foreach (string marchId in expired)
        {
            ActiveBubble bubble = activeByMarchId[marchId];
            activeByMarchId.Remove(marchId);
            Release(bubble);
        }
    }

    private void Place(ActiveBubble bubble)
    {
        if (worldCamera == null) worldCamera = Camera.main;
        if (worldCamera == null || bubble.Marker == null) return;
        Vector3 screenPoint = worldCamera.WorldToScreenPoint(bubble.Marker.transform.position + Vector3.up * worldHeight);
        bool onScreen = screenPoint.z > 0f;
        if (bubble.Rect.gameObject.activeSelf != onScreen) bubble.Rect.gameObject.SetActive(onScreen);
        if (!onScreen) return;
        Camera canvasCamera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
        RectTransformUtility.ScreenPointToLocalPointInRectangle(rootRect, screenPoint, canvasCamera, out Vector2 localPoint);
        bubble.Rect.anchoredPosition = localPoint + screenOffset;
    }

    private void Animate(ActiveBubble bubble, float age)
    {
        float scale = popSeconds > 0f && age < popSeconds ? Mathf.Lerp(0.6f, 1f, age / popSeconds) : 1f;
        bubble.Rect.localScale = new Vector3(scale, scale, 1f);
        bubble.Group.alpha = fadeSeconds > 0f ? Mathf.Clamp01((lifetimeSeconds - age) / fadeSeconds) : 1f;
    }

    private ActiveBubble Rent()
    {
        if (pool.Count > 0) return pool.Pop();
        RectTransform rect = Instantiate(bubbleTemplate, rootRect);
        rect.gameObject.name = "EmoteBubble";
        CanvasGroup group = rect.GetComponent<CanvasGroup>();
        if (group == null) group = rect.gameObject.AddComponent<CanvasGroup>();
        group.blocksRaycasts = false;
        group.interactable = false;
        return new ActiveBubble
        {
            Rect = rect,
            Group = group,
            Label = rect.GetComponentInChildren<TextMeshProUGUI>(true),
        };
    }

    private void Release(ActiveBubble bubble)
    {
        bubble.Marker = null;
        bubble.Rect.gameObject.SetActive(false);
        pool.Push(bubble);
    }
}
