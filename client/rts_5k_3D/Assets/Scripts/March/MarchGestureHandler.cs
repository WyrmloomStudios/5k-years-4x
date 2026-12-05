using UnityEngine;
using UnityEngine.InputSystem;
using System.Collections;
using System.Collections.Generic;

[RequireComponent(typeof(Collider))]
public class MarchGestureHandler : MonoBehaviour
{
    [Header("Settings")]
    [Tooltip("World-space distance the cursor must move before a drag (vs click) is registered.")]
    [SerializeField] private float dragThreshold = 0.2f;
    [Tooltip("Y offset applied to the preview line so it sits above the terrain instead of clipping into it.")]
    [SerializeField] private float lineYOffset = 0.1f;

    [Header("References")]
    [SerializeField] private GameObject mainCanvas;
    [SerializeField] private MarchConfirmUI marchConfirmUI;

    private MarchPathRenderer pathRenderer;
    private Camera cam;

    private bool isPressing = false;
    private bool isDragging = false;
    private Vector3 pressCursorWorld;
    private Vector3 lastDragWorld;
    private bool confirmOpen;
    private Vector3 confirmEndWorld;

    public static bool IsPressingGestureSource = false;
    public static bool IsDraggingMarch = false;

    public struct DropTarget
    {
        public string KingdomId;
        public string NpcId;
        public string MarchId;
        public string NodeId;
        public string AllianceBuildingId;

        public bool IsEmpty =>
            string.IsNullOrEmpty(KingdomId)
            && string.IsNullOrEmpty(NpcId)
            && string.IsNullOrEmpty(MarchId)
            && string.IsNullOrEmpty(NodeId)
            && string.IsNullOrEmpty(AllianceBuildingId);
    }

    private void Awake()
    {
        cam = Camera.main;
        mainCanvas = GameObject.FindWithTag("MainCanvas");
        if (mainCanvas == null)
        {
            Debug.LogError("MainCanvas not found");
        }
    }

    private void Start()
    {
        marchConfirmUI = UiManager.Instance?.marchConfirmUI;
    }

    private MarchPathRenderer GetPathRenderer()
    {
        if (pathRenderer == null)
            pathRenderer = FindAnyObjectByType<MarchPathRenderer>();
        return pathRenderer;
    }

    private bool IsOwnSource
    {
        get
        {
            KingdomMarker kingdom = GetComponent<KingdomMarker>();
            return kingdom != null && kingdom.IsOwnKingdom;
        }
    }

    private void OnMouseDown()
    {
        if (!isActiveAndEnabled || !IsOwnSource) return;
        if (SelectionManager.IsPointerOverUI()) return;
        IsPressingGestureSource = true;
        isPressing = true;
        pressCursorWorld = GetPointerWorldPos();
        lastDragWorld = transform.position;
    }

    private void Update()
    {
        if (isDragging) DrawPreview(transform.position, lastDragWorld);
        else if (confirmOpen) DrawPreview(transform.position, confirmEndWorld);
    }

    private void OnDisable()
    {
        if (isPressing) CancelGesture();
    }

    private void CancelGesture()
    {
        isPressing = false;
        isDragging = false;
        IsPressingGestureSource = false;
        IsDraggingMarch = false;
        SelectionManager.Instance?.ClearHoverPreview();
        GetPathRenderer()?.ClearPath();
    }

    private void OnMouseDrag()
    {
        if (!isPressing) return;
        if (UIUtils.ActiveTouchCount() > 1)
        {
            CancelGesture();
            return;
        }

        var currentPos = GetPointerWorldPos();
        if (!isDragging && Vector3.Distance(currentPos, pressCursorWorld) <= dragThreshold) return;

        IsDraggingMarch = true;
        isDragging = true;

        var hovered = GetValidDropTarget();
        SelectionManager.Instance?.SetHoverPreview(hovered);
        if (hovered != null) currentPos = hovered.transform.position;

        lastDragWorld = currentPos;

        DrawPreview(transform.position, currentPos);
    }

    private Selectable GetSelectableUnderCursor()
    {
        return SelectionManager.Instance?.RaycastSelectable(UIUtils.GetPointerPosition());
    }

    private Selectable GetValidDropTarget()
    {
        var hovered = GetSelectableUnderCursor();
        if (hovered == null) return null;

        var ownSelectable = GetComponent<Selectable>();
        if (hovered == ownSelectable) return null;

        var hoveredMarch = hovered.GetComponent<MarchMarker>();
        if (hoveredMarch != null && hoveredMarch.IsOwnMarch) return null;

        return hovered;
    }

    private void DrawPreview(Vector3 from, Vector3 to)
    {
        var renderer = GetPathRenderer();
        if (renderer == null) return;

        var lift = Vector3.up * lineYOffset;
        renderer.DrawPath(new List<Vector3> { from + lift, to + lift });
    }

    private void OnMouseUp()
    {
        IsPressingGestureSource = false;
        IsDraggingMarch = false;
        SelectionManager.Instance?.ClearHoverPreview();

        if (!isPressing) return;
        isPressing = false;

        var renderer = GetPathRenderer();

        if (!isDragging)
        {
            renderer?.ClearPath();
            return;
        }
        isDragging = false;

        var endPoint = lastDragWorld;
        var drop = new DropTarget();

        var hoveredKingdom = GetKingdomUnderCursor();
        if (hoveredKingdom != null && hoveredKingdom != GetComponent<KingdomMarker>())
        {
            endPoint = hoveredKingdom.transform.position;
            drop.KingdomId = hoveredKingdom.KingdomId;
        }
        else
        {
            var hovered = GetValidDropTarget();
            if (hovered != null)
            {
                var enemyMarch = hovered.GetComponent<MarchMarker>();
                if (enemyMarch != null && !enemyMarch.IsOwnMarch)
                {
                    endPoint = hovered.transform.position;
                    drop.MarchId = enemyMarch.MarchId;
                }
                else
                {
                    var npc = hovered.GetComponent<NpcMarker>();
                    NodeMarker node = hovered.GetComponent<NodeMarker>();
                    AllianceBuildingMarker allianceBuilding = hovered.GetComponent<AllianceBuildingMarker>();
                    if (allianceBuilding != null && allianceBuilding.Data != null && allianceBuilding.Data.IsOwnAlliance)
                    {
                        endPoint = hovered.transform.position;
                        drop.AllianceBuildingId = allianceBuilding.BuildingId;
                    }
                    else if (npc != null && !string.IsNullOrEmpty(npc.NpcId))
                    {
                        endPoint = hovered.transform.position;
                        drop.NpcId = npc.NpcId;
                    }
                    else if (node != null && !string.IsNullOrEmpty(node.NodeId) && string.IsNullOrEmpty(node.Data?.occupiedByMarchId))
                    {
                        endPoint = hovered.transform.position;
                        drop.NodeId = node.NodeId;
                    }
                }
            }
        }

        ShowConfirmUI(endPoint, drop);
    }

    private KingdomMarker GetKingdomUnderCursor()
    {
        if (cam == null) cam = Camera.main;
        if (cam == null || Pointer.current == null) return null;

        var ray = cam.ScreenPointToRay(UIUtils.GetPointerPosition());
        if (Physics.Raycast(ray, out RaycastHit hit, 1000f))
            return hit.collider.GetComponentInParent<KingdomMarker>();
        return null;
    }

    private void ShowConfirmUI(Vector3 worldPos, DropTarget drop)
    {
        if (marchConfirmUI == null)
            marchConfirmUI = UiManager.Instance?.marchConfirmUI;

        if (marchConfirmUI == null)
        {
            Debug.LogError("[MarchGesture] MarchConfirmUI unavailable — cannot open the march dialog.");
            return;
        }

        Debug.Log(
            $"[MarchGesture] ShowConfirmUI fired (kingdom={drop.KingdomId ?? "-"}, " +
            $"npc={drop.NpcId ?? "-"}, march={drop.MarchId ?? "-"}, node={drop.NodeId ?? "-"}, " +
            $"building={drop.AllianceBuildingId ?? "-"})");

        MarchPathRenderer renderer = GetPathRenderer();
        confirmOpen = true;
        confirmEndWorld = worldPos;
        marchConfirmUI.gameObject.SetActive(true);
        marchConfirmUI.Init(worldPos, drop, () =>
        {
            confirmOpen = false;
            renderer?.ClearPath();
        }, () =>
        {
            confirmOpen = false;
            renderer?.ClearPath();
        }, TroopManager.Instance.GetTroops());
    }

    private Vector3 GetPointerWorldPos()
    {
        Vector2 screenPos = UIUtils.GetPointerPosition();

        if (WorldMapManager.Instance != null &&
            WorldMapManager.Instance.TryRaycastGround(screenPos, out Vector3 ground))
            return ground;

        return MapCameraController.Instance != null
            ? MapCameraController.Instance.ScreenToWorldOnGround(screenPos)
            : Vector3.zero;
    }
}
