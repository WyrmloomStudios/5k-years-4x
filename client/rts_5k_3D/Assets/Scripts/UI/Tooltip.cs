using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;
using TMPro;

[RequireComponent(typeof(RectTransform), typeof(CanvasGroup))]
public class Tooltip : MonoBehaviour
{
    public static Tooltip Instance { get; private set; }

    [Header("References")]
    [SerializeField] private TMP_Text titleText;
    [SerializeField] private TMP_Text bodyText;
    [SerializeField] private Image iconImage;

    [Header("Behaviour")]
    [Tooltip("Offset from the pointer, in canvas units.")]
    [SerializeField] private Vector2 pointerOffset = new Vector2(16f, -16f);
    [Tooltip("Widest the panel may grow before the body wraps.")]
    [SerializeField] private float maxWidth = 700f;
    [Tooltip("Keep the panel at least this far from the screen edges.")]
    [SerializeField] private float edgePadding = 8f;
    [Tooltip("While visible, track the pointer every frame (nice for mouse hover).")]
    [SerializeField] private bool followPointer = true;

    private RectTransform rectTransform;
    private CanvasGroup canvasGroup;
    private Canvas canvas;
    private RectTransform canvasRect;
    private object owner;
    private bool visible;
    private bool latched;

    private static readonly List<RaycastResult> raycastResults = new();

    public bool IsShownBy(object candidate) => visible && owner == candidate;

    public bool IsLatched => latched;

    private Camera EventCamera => canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay
        ? canvas.worldCamera
        : null;

    public bool ContainsScreenPoint(Vector2 screenPosition)
    {
        if (!visible) return false;

        return RectTransformUtility.RectangleContainsScreenPoint(
            rectTransform, screenPosition, EventCamera);
    }

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;

        rectTransform = (RectTransform)transform;
        canvasGroup = GetComponent<CanvasGroup>();
        canvas = GetComponentInParent<Canvas>();
        if (canvas != null) canvasRect = (RectTransform)canvas.rootCanvas.transform;

        SetVisible(false);
    }

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    public void Show(TooltipData data, Vector2 screenPosition, object owner = null, bool latch = false)
    {
        if (data == null)
        {
            Hide(owner);
            return;
        }

        this.owner = owner;
        latched = latch;

        titleText.text = data.Title;
        titleText.gameObject.SetActive(!string.IsNullOrEmpty(data.Title));

        bodyText.text = data.Body;
        bodyText.gameObject.SetActive(!string.IsNullOrEmpty(data.Body));

        if (iconImage != null)
        {
            iconImage.sprite = data.Icon;
            iconImage.gameObject.SetActive(data.Icon != null);
        }

        SetVisible(true);
        ResizeToContent();
        PositionAt(screenPosition);
    }

    private void ResizeToContent()
    {
        rectTransform.SetSizeWithCurrentAnchors(RectTransform.Axis.Horizontal, maxWidth);
        LayoutRebuilder.ForceRebuildLayoutImmediate(rectTransform);

        float preferredWidth = LayoutUtility.GetPreferredWidth(rectTransform);
        rectTransform.SetSizeWithCurrentAnchors(
            RectTransform.Axis.Horizontal, Mathf.Min(preferredWidth, maxWidth));
        LayoutRebuilder.ForceRebuildLayoutImmediate(rectTransform);
    }

    public void Hide(object owner = null)
    {
        if (owner != null && this.owner != null && this.owner != owner) return;
        this.owner = null;
        latched = false;
        SetVisible(false);
    }

    private void Update()
    {
        if (visible && latched
            && UIUtils.PointerPressedThisFrame()
            && !PointerIsOverOwner())
        {
            Hide();
        }
    }

    private void LateUpdate()
    {
        if (visible && followPointer && !latched)
            PositionAt(UIUtils.GetPointerPosition());
    }

    private bool PointerIsOverOwner()
    {
        GameObject ownerGo = (owner as Component)?.gameObject ?? owner as GameObject;
        if (ownerGo == null || EventSystem.current == null) return false;

        var pointerData = new PointerEventData(EventSystem.current)
        {
            position = UIUtils.GetPointerPosition(),
        };
        raycastResults.Clear();
        EventSystem.current.RaycastAll(pointerData, raycastResults);

        foreach (var result in raycastResults)
        {
            if (result.gameObject.transform.IsChildOf(ownerGo.transform))
                return true;
        }
        return false;
    }

    private void PositionAt(Vector2 screenPosition)
    {
        if (canvasRect == null) return;

        RectTransformUtility.ScreenPointToLocalPointInRectangle(
            canvasRect, screenPosition, EventCamera, out Vector2 pointer);

        Vector2 size = rectTransform.rect.size;
        Vector2 pivot = rectTransform.pivot;
        Vector2 half = canvasRect.rect.size * 0.5f;
        Vector2 halfPanel = size * 0.5f;

        float offX = Mathf.Abs(pointerOffset.x);
        float offY = Mathf.Abs(pointerOffset.y);

        float rightCenter = pointer.x + offX + halfPanel.x;
        float leftCenter = pointer.x - offX - halfPanel.x;
        bool rightFits = rightCenter + halfPanel.x <= half.x - edgePadding;
        bool leftFits = leftCenter - halfPanel.x >= -half.x + edgePadding;
        float centerX = pointerOffset.x >= 0f
            ? (rightFits || !leftFits ? rightCenter : leftCenter)
            : (leftFits || !rightFits ? leftCenter : rightCenter);

        float belowCenter = pointer.y - offY - halfPanel.y;
        float aboveCenter = pointer.y + offY + halfPanel.y;
        bool belowFits = belowCenter - halfPanel.y >= -half.y + edgePadding;
        bool aboveFits = aboveCenter + halfPanel.y <= half.y - edgePadding;
        float centerY = pointerOffset.y <= 0f
            ? (belowFits || !aboveFits ? belowCenter : aboveCenter)
            : (aboveFits || !belowFits ? aboveCenter : belowCenter);

        Vector2 anchored = new Vector2(centerX, centerY)
            + new Vector2(size.x * (pivot.x - 0.5f), size.y * (pivot.y - 0.5f));

        anchored.x = Mathf.Clamp(anchored.x,
            -half.x + (size.x * pivot.x) + edgePadding,
            half.x - (size.x * (1f - pivot.x)) - edgePadding);
        anchored.y = Mathf.Clamp(anchored.y,
            -half.y + (size.y * pivot.y) + edgePadding,
            half.y - (size.y * (1f - pivot.y)) - edgePadding);

        rectTransform.anchoredPosition = anchored;
    }

    private void SetVisible(bool value)
    {
        visible = value;
        canvasGroup.alpha = value ? 1f : 0f;
        canvasGroup.blocksRaycasts = false;
        canvasGroup.interactable = false;

        if (value) transform.SetAsLastSibling();
    }
}
