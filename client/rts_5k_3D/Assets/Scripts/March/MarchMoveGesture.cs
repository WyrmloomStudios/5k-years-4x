using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;

public class MarchMoveGesture
{
    private readonly Func<string> marchIdSource;
    private readonly Func<Vector3> sourcePositionSource;
    private readonly Func<Selectable> ownSelectableSource;
    private readonly float dragThreshold;
    private readonly float lineYOffset;

    private MarchPathRenderer pathRenderer;
    private Camera cam;
    private Vector3 pressCursorWorld;
    private Vector3 lastDragWorld;

    public bool IsPressing { get; private set; }
    public bool IsDragging { get; private set; }

    public MarchMoveGesture(
        Func<string> marchIdSource,
        Func<Vector3> sourcePositionSource,
        Func<Selectable> ownSelectableSource,
        float dragThreshold,
        float lineYOffset)
    {
        this.marchIdSource = marchIdSource;
        this.sourcePositionSource = sourcePositionSource;
        this.ownSelectableSource = ownSelectableSource;
        this.dragThreshold = dragThreshold;
        this.lineYOffset = lineYOffset;
    }

    public void Begin()
    {
        MarchGestureHandler.IsPressingGestureSource = true;
        IsPressing = true;
        IsDragging = false;
        pressCursorWorld = GetPointerWorldPos();
        lastDragWorld = pressCursorWorld;
    }

    public void Tick()
    {
        if (IsDragging) DrawPreview(ProjectToGround(sourcePositionSource()), lastDragWorld);
    }

    public void Cancel()
    {
        IsPressing = false;
        IsDragging = false;
        MarchGestureHandler.IsPressingGestureSource = false;
        MarchGestureHandler.IsDraggingMarch = false;
        SelectionManager.Instance?.ClearHoverPreview();
        GetPathRenderer()?.ClearPath();
    }

    public void Continue()
    {
        if (!IsPressing) return;
        if (UIUtils.ActiveTouchCount() > 1)
        {
            Cancel();
            return;
        }

        Vector3 currentPos = GetPointerWorldPos();
        if (!IsDragging && Vector3.Distance(currentPos, pressCursorWorld) <= dragThreshold) return;

        MarchGestureHandler.IsDraggingMarch = true;
        IsDragging = true;

        Selectable hovered = GetValidDropTarget();
        SelectionManager.Instance?.SetHoverPreview(hovered);
        if (hovered != null) currentPos = hovered.transform.position;

        lastDragWorld = currentPos;
        DrawPreview(ProjectToGround(sourcePositionSource()), currentPos);
    }

    public void End()
    {
        MarchGestureHandler.IsPressingGestureSource = false;
        MarchGestureHandler.IsDraggingMarch = false;
        SelectionManager.Instance?.ClearHoverPreview();

        if (!IsPressing) return;
        IsPressing = false;

        MarchPathRenderer renderer = GetPathRenderer();
        if (!IsDragging)
        {
            renderer?.ClearPath();
            return;
        }
        IsDragging = false;

        Selectable hoveredTarget = GetValidDropTarget();

        MarchMarker hoveredEnemyMarch = hoveredTarget != null ? hoveredTarget.GetComponent<MarchMarker>() : null;
        if (hoveredEnemyMarch != null && !hoveredEnemyMarch.IsOwnMarch)
        {
            SendFollow(new { targetMarchId = hoveredEnemyMarch.MarchId });
            renderer?.ClearPath();
            return;
        }

        NpcMarker hoveredNpc = hoveredTarget != null ? hoveredTarget.GetComponent<NpcMarker>() : null;
        if (hoveredNpc != null && !string.IsNullOrEmpty(hoveredNpc.NpcId))
        {
            SendFollow(new { targetNpcId = hoveredNpc.NpcId });
            renderer?.ClearPath();
            return;
        }

        NodeMarker hoveredNode = hoveredTarget != null ? hoveredTarget.GetComponent<NodeMarker>() : null;
        if (hoveredNode != null && !string.IsNullOrEmpty(hoveredNode.NodeId) && string.IsNullOrEmpty(hoveredNode.Data?.occupiedByMarchId))
        {
            SendMove(hoveredNode.transform.position, null, hoveredNode.NodeId);
            renderer?.ClearPath();
            return;
        }

        Vector3 endPoint = GetPointerWorldPos();
        string targetKingdomId = null;
        KingdomMarker hoveredKingdom = GetKingdomUnderCursor();
        if (hoveredKingdom != null)
        {
            endPoint = hoveredKingdom.transform.position;
            targetKingdomId = hoveredKingdom.KingdomId;
            if (hoveredKingdom.IsOwnKingdom)
            {
                SendRecall();
                renderer?.ClearPath();
                return;
            }
        }

        SendMove(endPoint, targetKingdomId, null);
        renderer?.ClearPath();
    }

    private MarchPathRenderer GetPathRenderer()
    {
        if (pathRenderer == null) pathRenderer = UnityEngine.Object.FindAnyObjectByType<MarchPathRenderer>();
        return pathRenderer;
    }

    private Selectable GetValidDropTarget()
    {
        Selectable hovered = SelectionManager.Instance?.RaycastSelectable(UIUtils.GetPointerPosition());
        if (hovered == null) return null;
        if (hovered == ownSelectableSource()) return null;
        MarchMarker hoveredMarch = hovered.GetComponent<MarchMarker>();
        if (hoveredMarch != null && hoveredMarch.IsOwnMarch) return null;
        return hovered;
    }

    private void DrawPreview(Vector3 from, Vector3 to)
    {
        MarchPathRenderer renderer = GetPathRenderer();
        if (renderer == null) return;
        Vector3 lift = Vector3.up * lineYOffset;
        renderer.DrawPath(new List<Vector3> { from + lift, to + lift });
    }

    private static Vector3 ProjectToGround(Vector3 position)
    {
        WorldMapManager map = WorldMapManager.Instance;
        if (map != null) return map.ProjectToGround(position.x, position.z);
        return new Vector3(position.x, 0f, position.z);
    }

    private async void SendFollow(object body)
    {
        string marchId = marchIdSource();
        if (string.IsNullOrEmpty(marchId)) return;
        try
        {
            await ApiClient.Instance.Post($"/marches/{marchId}/follow", body);
        }
        catch (Exception exception)
        {
            Debug.LogError($"[MarchMoveGesture] Follow failed: {exception.Message}");
        }
    }

    private async void SendRecall()
    {
        string marchId = marchIdSource();
        if (string.IsNullOrEmpty(marchId)) return;
        try
        {
            await ApiClient.Instance.Post($"/marches/{marchId}/recall", new { });
        }
        catch (Exception exception)
        {
            Debug.LogError($"[MarchMoveGesture] Recall failed: {exception.Message}");
        }
    }

    private async void SendMove(Vector3 worldDestination, string targetKingdomId, string targetNodeId)
    {
        string marchId = marchIdSource();
        if (string.IsNullOrEmpty(marchId)) return;
        WorldMapManager map = WorldMapManager.Instance;
        if (map == null) return;

        Vector2 serverEnd = map.WorldPosToCoordFloat(worldDestination);
        try
        {
            await ApiClient.Instance.Post($"/marches/{marchId}/move", new
            {
                endX = serverEnd.x,
                endY = serverEnd.y,
                targetKingdomId,
                targetNodeId,
            });
        }
        catch (Exception exception)
        {
            Debug.LogError($"[MarchMoveGesture] Move failed: {exception.Message}");
        }
    }

    private KingdomMarker GetKingdomUnderCursor()
    {
        if (cam == null) cam = Camera.main;
        if (cam == null || Pointer.current == null) return null;
        Ray ray = cam.ScreenPointToRay(UIUtils.GetPointerPosition());
        if (Physics.Raycast(ray, out RaycastHit hit, 1000f))
            return hit.collider.GetComponentInParent<KingdomMarker>();
        return null;
    }

    private static Vector3 GetPointerWorldPos()
    {
        Vector2 screenPos = UIUtils.GetPointerPosition();
        if (WorldMapManager.Instance != null && WorldMapManager.Instance.TryRaycastGround(screenPos, out Vector3 ground))
            return ground;
        return MapCameraController.Instance != null
            ? MapCameraController.Instance.ScreenToWorldOnGround(screenPos)
            : Vector3.zero;
    }
}
