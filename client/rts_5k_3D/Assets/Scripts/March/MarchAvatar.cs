using System.Collections;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

public class MarchAvatar : MonoBehaviour, IPointerClickHandler, IBeginDragHandler, IDragHandler, IEndDragHandler
{
    private const float DragThreshold = 0.2f;
    private const float LineYOffset = 0.1f;
    private const float SelectWaitSeconds = 3f;

    private Image portrait;
    private Image statusPip;
    private string loadedIconKey;
    private MarchMoveGesture gesture;
    private Coroutine pendingSelect;

    public string MarchId { get; private set; }

    public void Init(Image portraitImage, Image statusImage)
    {
        portrait = portraitImage;
        statusPip = statusImage;
        gesture = new MarchMoveGesture(() => MarchId, MarchWorldPosition, OwnSelectable, DragThreshold, LineYOffset);
    }

    public void Bind(MarchData march, Color statusColor)
    {
        MarchId = march.id;
        statusPip.color = statusColor;
        LoadPortrait(march.commanderMarchIconKey);
    }

    public Vector3 MarchWorldPosition()
    {
        if (MarchManager.Instance != null && MarchManager.Instance.TryGetMarch(MarchId, out MarchMarker marker))
            return marker.transform.position;
        if (MarchManager.Instance != null && MarchManager.Instance.TryGetOwnMarch(MarchId, out MarchData march) && WorldMapManager.Instance != null)
            return WorldMapManager.Instance.CoordToWorldPos(march.endX, march.endY);
        return Vector3.zero;
    }

    private global::Selectable OwnSelectable()
    {
        return MarchManager.Instance != null && MarchManager.Instance.TryGetMarch(MarchId, out MarchMarker marker)
            ? marker.GetComponent<global::Selectable>()
            : null;
    }

    public void OnPointerClick(PointerEventData eventData)
    {
        if (eventData.dragging) return;
        MapCameraController.Instance?.MoveCameraTo(MarchWorldPosition());
        if (pendingSelect != null) StopCoroutine(pendingSelect);
        pendingSelect = StartCoroutine(SelectWhenAvailable());
    }

    private IEnumerator SelectWhenAvailable()
    {
        float giveUpAt = Time.unscaledTime + SelectWaitSeconds;
        while (Time.unscaledTime < giveUpAt)
        {
            global::Selectable selectable = MarchSelectable();
            if (selectable != null)
            {
                SelectionManager.Instance?.Select(selectable);
                break;
            }
            yield return null;
        }
        pendingSelect = null;
    }

    private global::Selectable MarchSelectable()
    {
        global::Selectable marchSelectable = OwnSelectable();
        if (marchSelectable != null) return marchSelectable;
        if (MarchManager.Instance == null || !MarchManager.Instance.TryGetOwnMarch(MarchId, out MarchData march)) return null;
        if (string.IsNullOrEmpty(march.targetNodeId) || NodeManager.Instance == null) return null;
        return NodeManager.Instance.TryGetNode(march.targetNodeId, out NodeMarker node)
            ? node.GetComponent<global::Selectable>()
            : null;
    }

    public void OnBeginDrag(PointerEventData eventData) => gesture.Begin();

    public void OnDrag(PointerEventData eventData) => gesture.Continue();

    public void OnEndDrag(PointerEventData eventData) => gesture.End();

    private void Update() => gesture?.Tick();

    private void OnDisable()
    {
        if (gesture != null && gesture.IsPressing) gesture.Cancel();
        pendingSelect = null;
    }

    private void LoadPortrait(string iconKey)
    {
        if (iconKey == loadedIconKey && portrait.sprite != null) return;
        loadedIconKey = iconKey;
        AddressableLoader loader = AddressableLoader.For(gameObject);
        loader.Release("portrait");
        portrait.sprite = null;
        portrait.enabled = false;
        if (string.IsNullOrEmpty(iconKey)) return;
        loader.LoadSprite(iconKey, sprite =>
        {
            if (portrait == null || loadedIconKey != iconKey) return;
            portrait.sprite = sprite;
            portrait.enabled = sprite != null;
        }, "portrait");
    }
}
