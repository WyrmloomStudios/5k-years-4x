using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class NodeActionButton : MonoBehaviour
{
    public static NodeActionButton Instance { get; private set; }

    [SerializeField] private Vector2 buttonSize = new Vector2(200f, 72f);
    [SerializeField] private Vector2 screenOffset = new Vector2(0f, -110f);
    [SerializeField] private float fontSize = 30f;
    [SerializeField] private Color gatherColor = new Color(0.776f, 0.565f, 0.247f, 1f);
    [SerializeField] private Color recallColor = new Color(0.4f, 0.65f, 0.95f, 1f);
    [SerializeField] private Color lockedColor = new Color(0.35f, 0.35f, 0.38f, 1f);
    [SerializeField] private Color labelColor = new Color(0.106f, 0.125f, 0.161f, 1f);

    private enum NodeAction { None, Gather, Locked, Recall }

    private RectTransform rootRect;
    private RectTransform buttonRect;
    private Image buttonBackground;
    private TextMeshProUGUI label;
    private Canvas canvas;
    private Camera worldCamera;
    private NodeMarker bound;
    private bool subscribed;
    private bool recalling;

    public static void EnsureExists()
    {
        if (Instance != null) return;
        Transform parent = UIUtils.ScreenHudParent();
        if (parent == null) return;
        GameObject host = new GameObject("NodeActionButton", typeof(RectTransform));
        host.layer = parent.gameObject.layer;
        host.transform.SetParent(parent, false);
        RectTransform hostRect = (RectTransform)host.transform;
        hostRect.anchorMin = Vector2.zero;
        hostRect.anchorMax = Vector2.one;
        hostRect.offsetMin = Vector2.zero;
        hostRect.offsetMax = Vector2.zero;
        host.AddComponent<NodeActionButton>();
    }

    private void Awake()
    {
        Instance = this;
        rootRect = (RectTransform)transform;
        Canvas parentCanvas = GetComponentInParent<Canvas>();
        canvas = parentCanvas != null ? parentCanvas.rootCanvas : null;
        Build();
    }

    private void OnEnable()
    {
        Canvas.willRenderCanvases += PositionBeforeRender;
        TrySubscribe();
    }

    private void Start() => TrySubscribe();

    private void OnDisable()
    {
        Canvas.willRenderCanvases -= PositionBeforeRender;
        if (subscribed && SelectionManager.Instance != null)
            SelectionManager.Instance.OnSelectionChanged -= OnSelectionChanged;
        subscribed = false;
        Bind(null);
    }

    private void OnDestroy()
    {
        if (Instance == this) Instance = null;
    }

    private void TrySubscribe()
    {
        if (subscribed || SelectionManager.Instance == null) return;
        SelectionManager.Instance.OnSelectionChanged += OnSelectionChanged;
        subscribed = true;
        OnSelectionChanged(SelectionManager.Instance.Current);
    }

    private void OnSelectionChanged(global::Selectable selected)
    {
        Bind(selected != null ? selected.GetComponent<NodeMarker>() : null);
    }

    private void Bind(NodeMarker marker)
    {
        if (bound != null) bound.OccupancyChanged -= Refresh;
        bound = marker;
        recalling = false;
        if (bound != null) bound.OccupancyChanged += Refresh;
        Refresh();
    }

    private NodeAction CurrentAction()
    {
        if (bound == null || bound.Data == null) return NodeAction.None;
        if (string.IsNullOrEmpty(bound.Data.occupiedByMarchId))
        {
            if (!bound.IsWild) return NodeAction.None;
            WildRequirementData requirement = bound.Data.data?.requires;
            return requirement != null && !requirement.IsMet() ? NodeAction.Locked : NodeAction.Gather;
        }
        bool own = bound.Data.occupantKingdomId == AuthManager.Instance?.KingdomId;
        return own ? NodeAction.Recall : NodeAction.None;
    }

    private void Refresh()
    {
        if (buttonRect == null) return;
        NodeAction action = CurrentAction();
        if (action == NodeAction.None)
        {
            buttonRect.gameObject.SetActive(false);
            return;
        }
        if (action == NodeAction.Recall)
        {
            label.text = recalling ? "Recalling..." : "Recall";
            buttonBackground.color = recallColor;
            return;
        }
        if (action == NodeAction.Locked)
        {
            label.text = bound.Data.data.requires.Text;
            buttonBackground.color = lockedColor;
            return;
        }
        string verb = bound.Data?.data?.verb;
        label.text = string.IsNullOrEmpty(verb) ? "Gather" : verb;
        buttonBackground.color = gatherColor;
    }

    private void PositionBeforeRender()
    {
        if (this == null || buttonRect == null) return;
        if (CurrentAction() == NodeAction.None)
        {
            if (buttonRect.gameObject.activeSelf) buttonRect.gameObject.SetActive(false);
            return;
        }
        if (worldCamera == null) worldCamera = Camera.main;
        bool onScreen = UIUtils.AnchorToWorld(buttonRect, rootRect, canvas, worldCamera, bound.transform.position, screenOffset);
        if (buttonRect.gameObject.activeSelf != onScreen) buttonRect.gameObject.SetActive(onScreen);
    }

    private void OnClicked()
    {
        switch (CurrentAction())
        {
            case NodeAction.Gather:
                OpenGatherConfirm();
                break;
            case NodeAction.Recall:
                Recall(bound.Data.occupiedByMarchId);
                break;
        }
    }

    private void OpenGatherConfirm()
    {
        MarchConfirmUI confirm = UiManager.Instance?.marchConfirmUI;
        if (confirm == null)
        {
            Debug.LogError("[NodeActionButton] MarchConfirmUI unavailable.");
            return;
        }
        MarchGestureHandler.DropTarget drop = new MarchGestureHandler.DropTarget { NodeId = bound.NodeId };
        confirm.gameObject.SetActive(true);
        confirm.Init(bound.transform.position, drop, () => { }, () => { }, TroopManager.Instance.GetTroops());
        SelectionManager.Instance?.Deselect();
    }

    private async void Recall(string marchId)
    {
        if (recalling || string.IsNullOrEmpty(marchId)) return;
        recalling = true;
        Refresh();
        try
        {
            await ApiClient.Instance.Post($"/marches/{marchId}/recall", new { });
            if (this != null) SelectionManager.Instance?.Deselect();
        }
        catch (Exception exception)
        {
            Debug.LogError($"[NodeActionButton] Recall {marchId} failed: {exception.Message}");
        }
        finally
        {
            recalling = false;
            if (this != null) Refresh();
        }
    }

    private void Build()
    {
        GameObject buttonObject = new GameObject("Action", typeof(RectTransform));
        buttonObject.layer = gameObject.layer;
        buttonObject.transform.SetParent(transform, false);
        buttonRect = (RectTransform)buttonObject.transform;
        buttonRect.anchorMin = buttonRect.anchorMax = new Vector2(0.5f, 0.5f);
        buttonRect.pivot = new Vector2(0.5f, 0.5f);
        buttonRect.sizeDelta = buttonSize;
        buttonBackground = buttonObject.AddComponent<Image>();
        buttonBackground.color = gatherColor;
        Button button = buttonObject.AddComponent<Button>();
        button.targetGraphic = buttonBackground;
        button.onClick.AddListener(OnClicked);

        GameObject labelObject = new GameObject("Label", typeof(RectTransform));
        labelObject.layer = gameObject.layer;
        labelObject.transform.SetParent(buttonRect, false);
        RectTransform labelRect = (RectTransform)labelObject.transform;
        labelRect.anchorMin = Vector2.zero;
        labelRect.anchorMax = Vector2.one;
        labelRect.offsetMin = Vector2.zero;
        labelRect.offsetMax = Vector2.zero;
        label = labelObject.AddComponent<TextMeshProUGUI>();
        label.font = TMP_Settings.defaultFontAsset;
        label.fontSize = fontSize;
        label.fontStyle = FontStyles.Bold;
        label.color = labelColor;
        label.alignment = TextAlignmentOptions.Center;
        label.raycastTarget = false;

        buttonObject.SetActive(false);
    }
}
