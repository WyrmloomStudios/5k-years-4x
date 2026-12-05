using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class CombatBadge : MonoBehaviour
{
    private static readonly List<CombatBadge> Active = new List<CombatBadge>();

    [Header("Placement")]
    [Tooltip("World height of the badge above the ground plane.")]
    [SerializeField] private float hoverHeight = 1.6f;
    [Tooltip("Screen pixels the badge sits above its army before avoidance pushes it around.")]
    [SerializeField] private float screenLift = 150f;
    [Tooltip("How much the away-from-enemy direction is tilted toward screen-up; 0 is purely opposite the enemy, 1 is mostly upward.")]
    [Range(0f, 1f)]
    [SerializeField] private float upwardBias = 0.3f;
    [Tooltip("Minimum screen distance kept between two badges.")]
    [SerializeField] private float badgeSeparation = 200f;
    [Tooltip("Minimum screen distance kept between a badge and every fighting army, its own included.")]
    [SerializeField] private float armyClearance = 160f;
    [Tooltip("Seconds the badge takes to settle onto its target; higher is lazier.")]
    [SerializeField] private float smoothTime = 0.22f;

    [Header("Leader line")]
    [SerializeField] private float lineStartHeight = 0.5f;
    [SerializeField] private float lineWidth = 0.035f;
    [Tooltip("Tint the badge frame with the relation colour as well as the line.")]
    [SerializeField] private bool tintFrame = true;

    [Header("Relation colours")]
    [SerializeField] private Color ownColor = new Color(0.95f, 0.78f, 0.3f, 1f);
    [SerializeField] private Color friendlyColor = new Color(0.35f, 0.9f, 0.4f, 1f);
    [SerializeField] private Color hostileColor = new Color(0.95f, 0.3f, 0.25f, 1f);

    [Header("Hostile badges")]
    [Tooltip("Multiplier on the screen lift for enemy badges so they sit further from the fight than your own.")]
    [SerializeField] private float hostileDistanceScale = 1.6f;
    [Tooltip("Multiplier on the badge's prefab scale for enemy badges.")]
    [SerializeField] private float hostileScale = 0.75f;

    private Vector3 baseScale = Vector3.one;
    private float distanceScale = 1f;

    private Combatant combatant;
    private MarchMarker marchMarker;
    private Transform badgeRoot;
    private RectTransform badgeRect;
    private Image frameImage;
    private LineRenderer line;
    private Material lineMaterial;
    private Camera cam;
    private Vector3 velocity;
    private Vector3 smoothedPosition;
    private Vector2 smoothedScreen;
    private bool visible;
    private bool placed;
    private readonly Vector3[] corners = new Vector3[4];

    public Vector2 CurrentScreen => smoothedScreen;
    public Vector3 AnchorWorld => transform.position + Vector3.up * lineStartHeight;

    public void Bind(Combatant owner, MarchDetailUI detailUi)
    {
        combatant = owner;
        marchMarker = GetComponent<MarchMarker>();
        if (detailUi == null) return;
        badgeRect = detailUi.GetComponent<RectTransform>();
        frameImage = detailUi.GetComponent<Image>();
        badgeRoot = detailUi.transform.parent != null ? detailUi.transform.parent : detailUi.transform;
        ConstantScreenSize screenSize = badgeRoot.GetComponent<ConstantScreenSize>();
        baseScale = screenSize != null ? screenSize.BaseScale : badgeRoot.localScale;
        EnsureLine();
    }

    public void SetVisible(bool shouldShow)
    {
        if (shouldShow && badgeRoot == null)
            Debug.LogWarning($"[CombatBadge] {name} has no detail UI bound; the badge cannot float");
        visible = shouldShow && badgeRoot != null;
        if (line != null) line.enabled = visible;
        if (visible)
        {
            if (!Active.Contains(this)) Active.Add(this);
            placed = false;
            ApplyRelationColor();
        }
        else
        {
            Active.Remove(this);
        }
    }

    private void OnDisable()
    {
        Active.Remove(this);
    }

    private void OnDestroy()
    {
        Active.Remove(this);
        if (lineMaterial != null) Destroy(lineMaterial);
    }

    private void EnsureLine()
    {
        if (line != null) return;
        GameObject lineObject = new GameObject("BadgeLine");
        lineObject.transform.SetParent(transform, false);
        line = lineObject.AddComponent<LineRenderer>();
        line.useWorldSpace = true;
        line.positionCount = 2;
        line.startWidth = lineWidth;
        line.endWidth = lineWidth;
        line.numCapVertices = 4;
        line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        line.receiveShadows = false;
        Shader shader = Shader.Find("Sprites/Default") ?? Shader.Find("Universal Render Pipeline/Unlit");
        lineMaterial = new Material(shader);
        line.sharedMaterial = lineMaterial;
        line.enabled = false;
    }

    private void ApplyRelationColor()
    {
        MarchMarker.ArmyRelation relation = marchMarker != null ? marchMarker.Relation : MarchMarker.ArmyRelation.Hostile;
        Color color = relation == MarchMarker.ArmyRelation.Own ? ownColor : relation == MarchMarker.ArmyRelation.Ally ? friendlyColor : hostileColor;
        bool hostile = relation == MarchMarker.ArmyRelation.Hostile;
        distanceScale = hostile ? hostileDistanceScale : 1f;
        if (badgeRoot != null)
        {
            Vector3 scaled = baseScale * (hostile ? hostileScale : 1f);
            ConstantScreenSize screenSize = badgeRoot.GetComponent<ConstantScreenSize>();
            if (screenSize != null) screenSize.SetBaseScale(scaled);
            else badgeRoot.localScale = scaled;
        }
        if (line != null)
        {
            line.startColor = color;
            line.endColor = color;
            if (lineMaterial != null) lineMaterial.color = color;
        }
        if (tintFrame && frameImage != null) frameImage.color = color;
    }

    private void LateUpdate()
    {
        if (!visible || badgeRoot == null) return;
        if (cam == null) cam = Camera.main;
        if (cam == null) return;

        float groundY = WorldMapManager.Instance != null ? WorldMapManager.Instance.GroundY : 0f;
        Vector3 anchor = AnchorWorld;
        Vector3 anchorScreen = cam.WorldToScreenPoint(anchor);
        if (anchorScreen.z <= 0f) return;

        Vector2 awayFromEnemies = AwayFromOthers(anchorScreen);
        Vector2 target = (Vector2)anchorScreen + awayFromEnemies * screenLift * distanceScale;
        for (int pass = 0; pass < 2; pass++)
        {
            foreach (CombatBadge other in Active)
            {
                if (other == this) continue;
                Vector3 otherAnchorScreen = cam.WorldToScreenPoint(other.AnchorWorld);
                if (otherAnchorScreen.z > 0f) target = PushOutOf(target, otherAnchorScreen, armyClearance, 1f);
                if (other.placed) target = PushOutOf(target, other.smoothedScreen, badgeSeparation, 0.5f);
            }
            target = PushOutOf(target, anchorScreen, armyClearance, 1f, awayFromEnemies);
        }

        Plane hoverPlane = new Plane(Vector3.up, new Vector3(0f, groundY + hoverHeight, 0f));
        Ray ray = cam.ScreenPointToRay(target);
        if (!hoverPlane.Raycast(ray, out float enter)) return;
        Vector3 worldTarget = ray.GetPoint(enter);

        if (!placed)
        {
            smoothedPosition = worldTarget;
            velocity = Vector3.zero;
            placed = true;
            Debug.Log($"[CombatBadge] {name} floating from {anchor} to {worldTarget} (root {badgeRoot.name})");
        }
        else
        {
            smoothedPosition = Vector3.SmoothDamp(smoothedPosition, worldTarget, ref velocity, smoothTime);
        }
        badgeRoot.position = smoothedPosition;
        smoothedScreen = cam.WorldToScreenPoint(smoothedPosition);

        if (line != null)
        {
            line.SetPosition(0, anchor);
            line.SetPosition(1, BadgeBottom());
        }
    }

    private Vector2 AwayFromOthers(Vector2 anchorScreen)
    {
        Vector2 sum = Vector2.zero;
        int count = 0;
        foreach (CombatBadge other in Active)
        {
            if (other == this) continue;
            Vector3 otherScreen = cam.WorldToScreenPoint(other.AnchorWorld);
            if (otherScreen.z <= 0f) continue;
            sum += (Vector2)otherScreen;
            count++;
        }
        if (count == 0) return Vector2.up;
        Vector2 away = anchorScreen - sum / count;
        if (away.sqrMagnitude < 1f) away = Vector2.up;
        Vector2 biased = away.normalized + Vector2.up * upwardBias;
        return biased.sqrMagnitude > 0.0001f ? biased.normalized : Vector2.up;
    }

    private static Vector2 PushOutOf(Vector2 point, Vector2 center, float radius, float strength, Vector2? fallback = null)
    {
        Vector2 away = point - center;
        float distance = away.magnitude;
        if (distance >= radius) return point;
        Vector2 direction = distance > 0.01f ? away / distance : (fallback ?? Vector2.up);
        return point + direction * (radius - distance) * strength;
    }

    private Vector3 BadgeBottom()
    {
        if (badgeRect == null) return smoothedPosition;
        badgeRect.GetWorldCorners(corners);
        Vector3 lowest = corners[0];
        for (int index = 1; index < corners.Length; index++)
        {
            if (corners[index].y < lowest.y) lowest = corners[index];
        }
        return new Vector3((corners[0].x + corners[2].x) * 0.5f, lowest.y, (corners[0].z + corners[2].z) * 0.5f);
    }
}
