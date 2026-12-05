using UnityEngine;
using DG.Tweening;

[RequireComponent(typeof(RectTransform))]
public class UISlideInLeft : MonoBehaviour
{
    [Header("Timing")]
    [SerializeField] private float duration = 0.35f;
    [SerializeField] private Ease slideInEase = Ease.OutCubic;
    [SerializeField] private Ease slideOutEase = Ease.InCubic;

    [Header("Offscreen")]
    [Tooltip("Extra horizontal distance (px) past the edge so the panel is fully hidden.")]
    [SerializeField] private float extraOffset = 50f;
    [Tooltip("Snap the panel to its hidden (offscreen) position on Awake.")]
    [SerializeField] private bool hideOnAwake = true;

    private RectTransform rect;
    private Vector2 shownPos;
    private bool captured;

    private void Awake()
    {
        rect = (RectTransform)transform;
        CaptureShownPosition();
        if (hideOnAwake) rect.anchoredPosition = HiddenPos();
    }

    private void CaptureShownPosition()
    {
        if (captured) return;
        rect = rect != null ? rect : (RectTransform)transform;
        shownPos = rect.anchoredPosition;
        captured = true;
    }

    private Vector2 HiddenPos()
    {
        float panelWidth = rect.rect.width;

        float reference = panelWidth;
        var canvas = GetComponentInParent<Canvas>();
        if (canvas != null && canvas.transform is RectTransform canvasRect)
            reference = canvasRect.rect.width;

        float slide = reference + panelWidth + extraOffset;
        return new Vector2(shownPos.x - slide, shownPos.y);
    }

    public Tween SlideInFromLeftEdge(System.Action onComplete = null)
    {
        CaptureShownPosition();
        rect.DOKill();

        if (!gameObject.activeSelf) gameObject.SetActive(true);
        rect.anchoredPosition = HiddenPos();

        return rect.DOAnchorPos(shownPos, duration)
            .SetEase(slideInEase)
            .SetLink(gameObject)
            .OnComplete(() => onComplete?.Invoke());
    }

    public Tween SlideOut(bool deactivateWhenDone = true, System.Action onComplete = null)
    {
        CaptureShownPosition();
        rect.DOKill();

        return rect.DOAnchorPos(HiddenPos(), duration)
            .SetEase(slideOutEase)
            .SetLink(gameObject)
            .OnComplete(() =>
            {
                if (deactivateWhenDone) gameObject.SetActive(false);
                onComplete?.Invoke();
            });
    }

    public void SlideIn() => SlideInFromLeftEdge();
    public void SlideOut() => SlideOut(true, null);

    private void OnDisable() => rect?.DOKill();
    private void OnDestroy() => rect?.DOKill();
}
