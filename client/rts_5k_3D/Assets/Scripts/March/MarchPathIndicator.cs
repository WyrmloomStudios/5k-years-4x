using UnityEngine;
using UnityEngine.Serialization;
using System.Collections.Generic;

public class MarchPathIndicator : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private MeshRenderer iconRenderer;
    [SerializeField] private LineRenderer routeLine;
    [Tooltip("Optional. If wired, the march's per-instance standoff radius from the server is pushed into the ring on Init so the visible perimeter matches the engagement perimeter exactly.")]
    [SerializeField] private SelectionRing selectionRing;

    [Header("Materials")]
    [SerializeField] private Material friendlyMaterial;
    [SerializeField] private Material enemyMaterial;

    [Header("Route Line")]
    [Tooltip("How far above the ground the flat route line is painted, just enough to avoid z-fighting.")]
    [SerializeField] private float routeArrowGroundLift = 0.05f;
    [Tooltip("How many ground samples to take along the remaining path each frame. Higher = smoother drape over terrain, slightly more raycasts per frame.")]
    [SerializeField] private int routeLineGroundSamples = 24;
    [Tooltip("World-space width of the arrow route line; chevrons are drawn twice as long as they are wide.")]
    [SerializeField] private float routeArrowWidth = 0.3f;
    [Tooltip("Optional shader source for the route line. Its shader is reused with the generated arrow texture; leave null for the built-in unlit fallback.")]
    [SerializeField] private Material routeLineMaterial;
    [Tooltip("Route arrow tint for your own marches.")]
    [FormerlySerializedAs("routeArrowColor")]
    [SerializeField] private Color ownRouteArrowColor = new Color(0.35f, 0.95f, 0.4f, 1f);
    [Tooltip("Route arrow tint for alliance members' marches.")]
    [SerializeField] private Color allyRouteArrowColor = new Color(0.3f, 0.6f, 1f, 1f);
    [Tooltip("Route arrow tint for everyone else's marches.")]
    [SerializeField] private Color hostileRouteArrowColor = new Color(0.95f, 0.3f, 0.25f, 1f);
    [Tooltip("Arrows per second that flow from the march toward its destination.")]
    [SerializeField] private float routeArrowSpeed = 2f;

    private static Texture2D arrowTexture;
    private Material routeArrowMaterial;
    private float routeArrowOffset;
    private MarchMarker.ArmyRelation relation = MarchMarker.ArmyRelation.Hostile;

    private const float CASTLE_FILTER_RADIUS = 2.5f;
    private const float FACING_LOOKAHEAD = 0.01f;
    private const float MIN_TRAVEL_SECONDS = 0.05f;
    private const float MIN_ROUTE_LENGTH = 0.001f;

    private List<Vector3> pathPoints = new();
    private float[] segmentLengths;
    private float totalPathLength;
    private float totalDuration;
    private float elapsedSeconds;
    private bool isMoving;

    private readonly List<Vector3> remainingRoutePoints = new();
    private readonly List<float> remainingSegmentLengths = new();
    private float remainingRouteLength;
    private Vector3[] routeLinePositions;

    private Vector3 lastDrawnPosition;
    private float lastDrawnProgress = -1f;

    public bool IsMoving => isMoving && elapsedSeconds > 0f;
    public bool IsAwaitingDeparture => isMoving && elapsedSeconds <= 0f;

    private float CurrentProgress =>
        totalDuration > 0f ? Mathf.Clamp01(elapsedSeconds / totalDuration) : 0f;

    private void Awake()
    {
        ConfigureRouteLine();
    }

    private void ConfigureRouteLine()
    {
        if (routeLine == null) return;

        routeLine.enabled = true;
        routeLine.useWorldSpace = true;
        routeLine.alignment = LineAlignment.TransformZ;
        routeLine.transform.rotation = Quaternion.LookRotation(Vector3.up, Vector3.forward);
        routeLine.startWidth = routeArrowWidth;
        routeLine.endWidth = routeArrowWidth;
        routeLine.textureMode = LineTextureMode.Tile;
        routeLine.textureScale = new Vector2(1f / Mathf.Max(routeArrowWidth * 2f, 0.01f), 1f);

        routeArrowMaterial = routeLineMaterial != null
            ? new Material(routeLineMaterial)
            : TransparentUnlitMaterial();
        if (routeArrowMaterial == null) return;

        routeArrowMaterial.mainTexture = ArrowTexture();
        routeLine.sharedMaterial = routeArrowMaterial;
        ApplyRouteArrowColor();
    }

    private Color RouteArrowColor => relation switch
    {
        MarchMarker.ArmyRelation.Own => ownRouteArrowColor,
        MarchMarker.ArmyRelation.Ally => allyRouteArrowColor,
        _ => hostileRouteArrowColor,
    };

    private void ApplyRouteArrowColor()
    {
        if (routeLine == null) return;
        Color color = RouteArrowColor;
        if (routeArrowMaterial != null) routeArrowMaterial.color = color;
        routeLine.startColor = color;
        routeLine.endColor = color;
    }

    private static Material TransparentUnlitMaterial()
    {
        Shader urpUnlit = Shader.Find("Universal Render Pipeline/Unlit");
        if (urpUnlit != null)
        {
            Material material = new Material(urpUnlit);
            material.SetFloat("_Surface", 1f);
            material.SetFloat("_Blend", 0f);
            material.SetFloat("_ZWrite", 0f);
            material.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
            material.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            material.SetFloat("_Cull", (float)UnityEngine.Rendering.CullMode.Off);
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent;
            return material;
        }
        Shader fallback = Shader.Find("Unlit/Transparent") ?? Shader.Find("Sprites/Default");
        return fallback != null ? new Material(fallback) : null;
    }

    private static Texture2D ArrowTexture()
    {
        if (arrowTexture != null) return arrowTexture;
        const int width = 64;
        const int height = 32;
        const int thickness = 7;
        arrowTexture = new Texture2D(width, height, TextureFormat.RGBA32, false)
        {
            name = "RouteArrow",
            wrapMode = TextureWrapMode.Repeat,
            filterMode = FilterMode.Bilinear,
        };
        Color32[] pixels = new Color32[width * height];
        for (int y = 0; y < height; y++)
        {
            int apexDistance = Mathf.Abs(y - height / 2);
            int leadingEdge = 44 - apexDistance;
            for (int x = 0; x < width; x++)
            {
                bool inside = x >= leadingEdge - thickness && x < leadingEdge && apexDistance < height / 2 - 1;
                pixels[y * width + x] = inside ? new Color32(255, 255, 255, 255) : new Color32(255, 255, 255, 0);
            }
        }
        arrowTexture.SetPixels32(pixels);
        arrowTexture.Apply();
        return arrowTexture;
    }

    private void OnDestroy()
    {
        if (routeArrowMaterial != null) Destroy(routeArrowMaterial);
    }

    private void ScrollRouteArrows()
    {
        if (routeArrowMaterial == null || routeLine == null || routeLine.positionCount < 2) return;
        routeArrowOffset -= routeArrowSpeed * Time.deltaTime;
        if (routeArrowOffset < -1000f) routeArrowOffset += 1000f;
        routeArrowMaterial.mainTextureOffset = new Vector2(routeArrowOffset, 0f);
    }

    public void SetRelation(MarchMarker.ArmyRelation newRelation)
    {
        relation = newRelation;
        bool friendly = relation != MarchMarker.ArmyRelation.Hostile;
        if (iconRenderer != null)
            iconRenderer.material = friendly ? friendlyMaterial : enemyMaterial;
        if (selectionRing != null)
            selectionRing.SetStance(SelectionRing.StanceFor(friendly));
        ApplyRouteArrowColor();
    }

    public void SetStandoffRadius(float standoffRadius)
    {
        if (selectionRing != null)
            selectionRing.SetStandoffDistance(standoffRadius);
    }

    public void Begin(MarchData march)
    {
        pathPoints = BuildPathPoints(march);
        PrecomputeSegments();

        if (march.status == "returning")
            BeginReturnFromState(march);
        else
            BeginOutbound(march);

        ApplyCurrentPosition();
        DrawRouteLine();
    }

    public void BeginMove(MarchData march)
    {
        if (march == null) return;

        pathPoints = BuildPathPoints(march);
        PrecomputeSegments();

        if (march.status == "returning")
            BeginReturnFromState(march);
        else
            BeginOutbound(march);

        ApplyCurrentPosition();
        DrawRouteLine();
    }

    private void BeginOutbound(MarchData march)
    {
        System.DateTime departedAt = ParseUtc(march.departedAt);
        System.DateTime arrivesAt = ParseUtc(march.arrivesAt);

        totalDuration = (float)(arrivesAt - departedAt).TotalSeconds;
        elapsedSeconds = Mathf.Min(SecondsSince(departedAt), totalDuration);
        isMoving = true;
    }

    private void BeginReturnFromState(MarchData march)
    {
        System.DateTime departedAt = ParseUtc(march.departedAt);
        System.DateTime arrivesAt = ParseUtc(march.arrivesAt);

        totalDuration = Mathf.Max(MIN_TRAVEL_SECONDS, (float)(arrivesAt - departedAt).TotalSeconds);
        elapsedSeconds = Mathf.Min(SecondsSince(departedAt), totalDuration);
        isMoving = true;
    }

    private static System.DateTime ParseUtc(string timestamp) =>
        System.DateTime.Parse(timestamp).ToUniversalTime();

    private static float SecondsSince(System.DateTime timestamp) =>
        (float)(ServerClock.UtcNow - timestamp).TotalSeconds;

    private void Update()
    {
        if (pathPoints.Count < 2) return;

        if (isMoving) AdvanceAlongPath();

        DrawRouteLine();
        ScrollRouteArrows();
    }

    private void AdvanceAlongPath()
    {
        if (totalDuration <= 0f || totalPathLength <= 0f)
        {
            transform.position = pathPoints[pathPoints.Count - 1];
            isMoving = false;
            return;
        }

        elapsedSeconds += Time.deltaTime;
        float progress = Mathf.Clamp01(elapsedSeconds / totalDuration);

        transform.position = GetPositionAlongPath(progress);
        FaceTravelDirection(progress);

        if (progress >= 1f) isMoving = false;
    }

    private void FaceTravelDirection(float progress)
    {
        if (progress >= 1f - FACING_LOOKAHEAD) return;

        Vector3 lookaheadPosition = GetPositionAlongPath(progress + FACING_LOOKAHEAD);
        Vector3 travelDirection = lookaheadPosition - transform.position;
        travelDirection.y = 0f;

        if (travelDirection != Vector3.zero)
            transform.rotation = Quaternion.LookRotation(travelDirection);
    }

    private void PrecomputeSegments()
    {
        segmentLengths = new float[pathPoints.Count - 1];
        totalPathLength = 0f;
        lastDrawnProgress = -1f;

        for (int segmentIndex = 0; segmentIndex < pathPoints.Count - 1; segmentIndex++)
        {
            float segmentLength = Vector3.Distance(
                pathPoints[segmentIndex],
                pathPoints[segmentIndex + 1]);

            segmentLengths[segmentIndex] = segmentLength;
            totalPathLength += segmentLength;
        }
    }

    private void ApplyCurrentPosition()
    {
        if (pathPoints.Count == 0) return;

        transform.position = GetPositionAlongPath(CurrentProgress);
    }

    private Vector3 GetPositionAlongPath(float progress)
    {
        if (pathPoints.Count == 0) return transform.position;
        if (pathPoints.Count == 1) return pathPoints[0];
        if (totalPathLength <= 0f) return pathPoints[0];

        float targetDistance = progress * totalPathLength;
        float traveledDistance = 0f;

        for (int segmentIndex = 0; segmentIndex < segmentLengths.Length; segmentIndex++)
        {
            float segmentLength = segmentLengths[segmentIndex];

            if (traveledDistance + segmentLength >= targetDistance)
            {
                float segmentProgress = segmentLength > 0f
                    ? (targetDistance - traveledDistance) / segmentLength
                    : 0f;

                return Vector3.Lerp(
                    pathPoints[segmentIndex],
                    pathPoints[segmentIndex + 1],
                    segmentProgress);
            }

            traveledDistance += segmentLength;
        }

        return pathPoints[pathPoints.Count - 1];
    }

    private int FindSegmentAtDistance(float targetDistance)
    {
        float traveledDistance = 0f;

        for (int segmentIndex = 0; segmentIndex < segmentLengths.Length; segmentIndex++)
        {
            if (traveledDistance + segmentLengths[segmentIndex] >= targetDistance)
                return segmentIndex;

            traveledDistance += segmentLengths[segmentIndex];
        }

        return segmentLengths.Length;
    }

    private List<Vector3> BuildPathPoints(MarchData march)
    {
        WorldMapManager worldMap = WorldMapManager.Instance;
        List<Vector3> worldPoints = new();

        Vector3 startWorld = CoordToWorld(worldMap, march.startX, march.startY);
        Vector3 endWorld = CoordToWorld(worldMap, march.endX, march.endY);

        worldPoints.Add(startWorld);

        if (!string.IsNullOrEmpty(march.pathPoints))
        {
            List<PathPoint> serverPoints =
                Newtonsoft.Json.JsonConvert.DeserializeObject<List<PathPoint>>(march.pathPoints);

            if (serverPoints != null)
            {
                foreach (PathPoint serverPoint in serverPoints)
                {
                    Vector3 worldPoint = CoordToWorld(worldMap, serverPoint.x, serverPoint.y);

                    if (HorizontalDistance(worldPoint, startWorld) < CASTLE_FILTER_RADIUS) continue;
                    if (HorizontalDistance(worldPoint, endWorld) < CASTLE_FILTER_RADIUS) continue;

                    worldPoints.Add(worldPoint);
                }
            }
        }

        worldPoints.Add(endWorld);
        return worldPoints;
    }

    private static Vector3 CoordToWorld(WorldMapManager worldMap, float mapX, float mapY) =>
        worldMap != null
            ? worldMap.CoordToWorldPos(mapX, mapY)
            : new Vector3(mapX, 0f, mapY);

    private static float HorizontalDistance(Vector3 from, Vector3 to)
    {
        float deltaX = from.x - to.x;
        float deltaZ = from.z - to.z;
        return Mathf.Sqrt(deltaX * deltaX + deltaZ * deltaZ);
    }

    private void DrawRouteLine()
    {
        if (routeLine == null) return;

        if (pathPoints.Count < 2 || segmentLengths == null)
        {
            ClearRouteLine();
            return;
        }

        float progress = CurrentProgress;
        Vector3 currentPosition = transform.position;

        if (currentPosition == lastDrawnPosition && Mathf.Approximately(progress, lastDrawnProgress))
            return;

        lastDrawnPosition = currentPosition;
        lastDrawnProgress = progress;

        if (progress >= 1f || !BuildRemainingRoute(currentPosition, progress))
        {
            ClearRouteLine();
            return;
        }

        SampleRouteLineOntoGround();
    }

    private void ClearRouteLine()
    {
        routeLine.positionCount = 0;
    }

    private bool BuildRemainingRoute(Vector3 currentPosition, float progress)
    {
        int currentSegmentIndex = FindSegmentAtDistance(progress * totalPathLength);

        remainingRoutePoints.Clear();
        remainingRoutePoints.Add(currentPosition);
        for (int pointIndex = currentSegmentIndex + 1; pointIndex < pathPoints.Count; pointIndex++)
            remainingRoutePoints.Add(pathPoints[pointIndex]);

        if (remainingRoutePoints.Count < 2) return false;

        remainingSegmentLengths.Clear();
        remainingRouteLength = 0f;
        for (int segmentIndex = 0; segmentIndex < remainingRoutePoints.Count - 1; segmentIndex++)
        {
            float segmentLength = Vector3.Distance(
                remainingRoutePoints[segmentIndex],
                remainingRoutePoints[segmentIndex + 1]);

            remainingSegmentLengths.Add(segmentLength);
            remainingRouteLength += segmentLength;
        }

        return remainingRouteLength >= MIN_ROUTE_LENGTH;
    }

    private void SampleRouteLineOntoGround()
    {
        int sampleCount = Mathf.Max(2, routeLineGroundSamples);
        if (routeLinePositions == null || routeLinePositions.Length != sampleCount)
            routeLinePositions = new Vector3[sampleCount];

        WorldMapManager worldMap = WorldMapManager.Instance;
        Vector3 heightOffset = Vector3.up * routeArrowGroundLift;

        for (int sampleIndex = 0; sampleIndex < sampleCount; sampleIndex++)
        {
            float sampleProgress = sampleIndex / (float)(sampleCount - 1);
            Vector3 samplePoint = GetPointAlongRemainingRoute(sampleProgress * remainingRouteLength);

            Vector3 groundedPoint = worldMap != null
                ? worldMap.ProjectToGround(samplePoint.x, samplePoint.z)
                : new Vector3(samplePoint.x, 0f, samplePoint.z);

            routeLinePositions[sampleIndex] = groundedPoint + heightOffset;
        }

        routeLine.positionCount = sampleCount;
        routeLine.SetPositions(routeLinePositions);
    }

    private Vector3 GetPointAlongRemainingRoute(float targetDistance)
    {
        float traveledDistance = 0f;

        for (int segmentIndex = 0; segmentIndex < remainingSegmentLengths.Count; segmentIndex++)
        {
            float segmentLength = remainingSegmentLengths[segmentIndex];

            if (traveledDistance + segmentLength >= targetDistance)
            {
                float segmentProgress = segmentLength > 0f
                    ? (targetDistance - traveledDistance) / segmentLength
                    : 0f;

                return Vector3.Lerp(
                    remainingRoutePoints[segmentIndex],
                    remainingRoutePoints[segmentIndex + 1],
                    segmentProgress);
            }

            traveledDistance += segmentLength;
        }

        return remainingRoutePoints[remainingRoutePoints.Count - 1];
    }

    [System.Serializable]
    private class PathPoint { public float x; public float y; }
}
