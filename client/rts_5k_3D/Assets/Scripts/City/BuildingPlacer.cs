using System;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem;
using UnityEngine.UI;

public class BuildingPlacer : MonoBehaviour
{
    public static BuildingPlacer Instance { get; private set; }

    [Header("Ghost materials")]
    [SerializeField] private Material ghostValidMaterial;
    [SerializeField] private Material ghostInvalidMaterial;

    [Header("Grid")]
    [SerializeField] private Color gridLineColor = new Color(1f, 1f, 1f, 0.4f);
    [SerializeField] private float gridLift = 0.02f;
    [SerializeField] private float footprintLift = 0.03f;

    [Header("Placement hint")]
    [SerializeField] private float hintBottomOffset = 120f;
    [SerializeField] private Vector2 hintSize = new Vector2(900f, 64f);
    [SerializeField] private float hintFontSize = 30f;
    [SerializeField] private Color hintOkColor = new Color(0.78f, 0.9f, 0.6f);
    [SerializeField] private Color hintBlockedColor = new Color(1f, 0.55f, 0.45f);
    [SerializeField] private Color hintBackdropColor = new Color(0f, 0f, 0f, 0.55f);

    public bool IsPlacing { get; private set; }
    public static bool IsPlacingNow => Instance != null && Instance.IsPlacing;
    public static event Action<bool> PlacingChanged;

    private BuildingDefinition currentDef;
    private GameObject ghost;
    private Renderer[] ghostRenderers;
    private float ghostYOffset;
    private int rotationStep;
    private PlacementFailure lastFailure = PlacementFailure.None;
    private Camera cam;
    private GameObject hintRoot;
    private TextMeshProUGUI hintText;
    private PlacedBuildingData moving;
    private GameObject movingVisual;
    private GameObject gridOverlay;
    private Material gridMaterial;
    private Texture2D gridTexture;

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;
    }

    public void BeginPlacement(string buildingId)
    {
        if (IsPlacing) CancelPlacement();
        EditModeManager.Instance.EnterEditMode();
        cam = Camera.main;

        currentDef = BuildingManager.Instance.GetDefinition(buildingId);
        if (currentDef == null) return;

        var prefab = currentDef.GetPrefab(BuildingManager.Instance.PlayerFaction);
        if (prefab == null) return;

        rotationStep = 0;

        ghost = Instantiate(prefab);
        ghost.name = "PlacementGhost";

        foreach (var col in ghost.GetComponentsInChildren<Collider>())
            col.enabled = false;
        foreach (var mono in ghost.GetComponentsInChildren<MonoBehaviour>())
            mono.enabled = false;
        foreach (var canvas in ghost.GetComponentsInChildren<Canvas>(true))
            canvas.gameObject.SetActive(false);

        ghostYOffset = BuildingManager.GroundOffset(ghost);
        AddFootprintQuad(currentDef.Id);
        ghostRenderers = ghost.GetComponentsInChildren<Renderer>();
        ApplyGhostMaterial(ghostValidMaterial);
        ShowGrid();
        lastFailure = PlacementFailure.None;
        ShowHint(PlacementFailure.None);

        IsPlacing = true;
        PlacingChanged?.Invoke(true);
    }

    public void BeginMove(PlacedBuildingData entry)
    {
        if (entry == null || BuildingManager.Instance == null) return;
        if (!BuildingManager.Instance.TryGetVisual(entry, out GameObject visual)) return;

        BeginPlacement(entry.BuildingId);
        if (!IsPlacing) return;

        moving = entry;
        movingVisual = visual;
        movingVisual.SetActive(false);
        rotationStep = entry.RotationStep;
        ShowHint(PlacementFailure.None);
    }

    public void CancelPlacement()
    {
        bool wasPlacing = IsPlacing;
        if (movingVisual != null) movingVisual.SetActive(true);
        moving = null;
        movingVisual = null;
        if (ghost != null) Destroy(ghost);
        if (gridOverlay != null) Destroy(gridOverlay);
        gridOverlay = null;
        if (hintRoot != null) Destroy(hintRoot);
        hintRoot = null;
        hintText = null;
        ghost = null;
        currentDef = null;
        IsPlacing = false;
        if (wasPlacing) PlacingChanged?.Invoke(false);
    }

    private void Update()
    {
        if (!IsPlacing) return;

        if (cam == null)
        {
            cam = Camera.main;
            if (cam == null) return;
        }

        Vector2 pointerPos;
        bool confirmPressed = false;

        if (Touchscreen.current != null &&
            Touchscreen.current.primaryTouch.press.isPressed)
        {
            pointerPos = Touchscreen.current.primaryTouch.position.ReadValue();
            confirmPressed = Touchscreen.current.primaryTouch.press.wasReleasedThisFrame;
        }
        else if (Mouse.current != null)
        {
            pointerPos = Mouse.current.position.ReadValue();
            confirmPressed = Mouse.current.leftButton.wasPressedThisFrame;
        }
        else
        {
            return;
        }

        var kb = Keyboard.current;
        if (kb != null && kb.rKey.wasPressedThisFrame)
            rotationStep = (rotationStep + 1) % 4;

        bool cancelPressed =
            (kb != null && kb.escapeKey.wasPressedThisFrame) ||
            (Mouse.current != null && Mouse.current.rightButton.wasPressedThisFrame);

        if (cancelPressed)
        {
            CancelPlacement();
            return;
        }

        Vector3 pointerGround = ScreenToGround(pointerPos);
        Vector2 snapped = BuildingManager.Instance.SnapToGrid(
            currentDef.Id, pointerGround.x, pointerGround.z, rotationStep);
        Vector3 groundPoint = new Vector3(snapped.x, 0f, snapped.y);
        ghost.transform.position = new Vector3(
            groundPoint.x, 0.01f + ghostYOffset, groundPoint.z);
        ghost.transform.rotation = Quaternion.Euler(0f, rotationStep * 90f, 0f);

        PlacementFailure failure = BuildingManager.Instance.ValidatePlacement(
            currentDef.Id, groundPoint.x, groundPoint.z, rotationStep, moving);
        bool valid = failure == PlacementFailure.None;

        if (failure != lastFailure)
        {
            ApplyGhostMaterial(valid ? ghostValidMaterial : ghostInvalidMaterial);
            ShowHint(failure);
            lastFailure = failure;
        }

        if (confirmPressed && !IsPointerOverUI(pointerPos) && valid)
        {
            if (moving != null)
                BuildingManager.Instance.MoveBuilding(moving, groundPoint.x, groundPoint.z, rotationStep);
            else
                BuildingManager.Instance.PlaceBuilding(
                    currentDef.Id, groundPoint.x, groundPoint.z, rotationStep);
            CancelPlacement();
            EditModeManager.Instance.ExitEditMode();
        }
    }

    private void AddFootprintQuad(string buildingId)
    {
        if (!BuildingManager.Instance.FootprintOf(buildingId, out Vector2 footprint, out float _)) return;
        GameObject quad = GameObject.CreatePrimitive(PrimitiveType.Quad);
        quad.name = "Footprint";
        Destroy(quad.GetComponent<Collider>());
        quad.transform.SetParent(ghost.transform, false);
        quad.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
        quad.transform.localScale = new Vector3(footprint.x, footprint.y, 1f);
        quad.transform.localPosition = new Vector3(0f, footprintLift - ghostYOffset, 0f);
    }

    private void ShowGrid()
    {
        if (BuildingManager.Instance == null) return;
        Rect bounds = BuildingManager.Instance.CityBounds;
        float gridSize = BuildingManager.Instance.GridSize;
        if (gridSize <= 0f) return;

        if (gridTexture == null) gridTexture = BuildGridTexture();
        if (gridMaterial == null && ghostValidMaterial != null)
        {
            gridMaterial = new Material(ghostValidMaterial);
            gridMaterial.name = "BuildGrid";
            gridMaterial.SetTexture("_BaseMap", gridTexture);
        }
        if (gridMaterial == null) return;
        gridMaterial.SetColor("_BaseColor", gridLineColor);
        gridMaterial.SetTextureScale("_BaseMap", new Vector2(bounds.width / gridSize, bounds.height / gridSize));

        gridOverlay = GameObject.CreatePrimitive(PrimitiveType.Quad);
        gridOverlay.name = "BuildGrid";
        Destroy(gridOverlay.GetComponent<Collider>());
        gridOverlay.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
        gridOverlay.transform.localScale = new Vector3(bounds.width, bounds.height, 1f);
        gridOverlay.transform.position = new Vector3(bounds.center.x, gridLift, bounds.center.y);
        gridOverlay.GetComponent<Renderer>().sharedMaterial = gridMaterial;
    }

    private static Texture2D BuildGridTexture()
    {
        const int size = 64;
        const int line = 2;
        Texture2D texture = new Texture2D(size, size, TextureFormat.RGBA32, true);
        texture.name = "BuildGridCell";
        texture.wrapMode = TextureWrapMode.Repeat;
        texture.filterMode = FilterMode.Bilinear;
        Color32[] pixels = new Color32[size * size];
        Color32 clear = new Color32(255, 255, 255, 0);
        Color32 edge = new Color32(255, 255, 255, 255);
        for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
                pixels[y * size + x] = x < line || y < line ? edge : clear;
        texture.SetPixels32(pixels);
        texture.Apply();
        return texture;
    }

    private void OnDestroy()
    {
        if (gridMaterial != null) Destroy(gridMaterial);
        if (gridTexture != null) Destroy(gridTexture);
    }

    private Vector3 ScreenToGround(Vector2 screenPos)
    {
        var ray = cam.ScreenPointToRay(screenPos);
        var plane = new Plane(Vector3.up, Vector3.zero);
        return plane.Raycast(ray, out float dist)
            ? ray.GetPoint(dist)
            : Vector3.zero;
    }

    private void ApplyGhostMaterial(Material mat)
    {
        if (mat == null) return;
        foreach (var r in ghostRenderers)
        {
            var mats = new Material[r.sharedMaterials.Length];
            for (int i = 0; i < mats.Length; i++) mats[i] = mat;
            r.sharedMaterials = mats;
        }
    }

    private static bool IsPointerOverUI(Vector2 screenPos)
    {
        return SelectionManager.IsPointerOverUI(screenPos);
    }

    private void ShowHint(PlacementFailure failure)
    {
        if (hintRoot == null && !BuildHint()) return;
        hintText.text = failure switch
        {
            PlacementFailure.OutOfBounds => "Outside the build area",
            PlacementFailure.OverlapsExisting => "Overlaps another building",
            PlacementFailure.UnknownBuilding => "This building can't be placed",
            _ => moving != null
                ? "Tap to move   \u2022   R rotates   \u2022   Esc cancels"
                : "Tap to place   \u2022   R rotates   \u2022   Esc cancels",
        };
        hintText.color = failure == PlacementFailure.None ? hintOkColor : hintBlockedColor;
    }

    private bool BuildHint()
    {
        Transform parent = UIUtils.ScreenHudParent();
        if (parent == null) return false;

        hintRoot = new GameObject("PlacementHint", typeof(RectTransform));
        hintRoot.layer = parent.gameObject.layer;
        hintRoot.transform.SetParent(parent, false);
        RectTransform rootRect = (RectTransform)hintRoot.transform;
        rootRect.anchorMin = new Vector2(0.5f, 0f);
        rootRect.anchorMax = new Vector2(0.5f, 0f);
        rootRect.pivot = new Vector2(0.5f, 0f);
        rootRect.anchoredPosition = new Vector2(0f, hintBottomOffset);
        rootRect.sizeDelta = hintSize;
        Image backdrop = hintRoot.AddComponent<Image>();
        backdrop.color = hintBackdropColor;
        backdrop.raycastTarget = false;

        GameObject label = new GameObject("Label", typeof(RectTransform));
        label.layer = hintRoot.layer;
        label.transform.SetParent(hintRoot.transform, false);
        RectTransform labelRect = (RectTransform)label.transform;
        labelRect.anchorMin = Vector2.zero;
        labelRect.anchorMax = Vector2.one;
        labelRect.offsetMin = new Vector2(16f, 4f);
        labelRect.offsetMax = new Vector2(-16f, -4f);
        hintText = label.AddComponent<TextMeshProUGUI>();
        hintText.font = TMP_Settings.defaultFontAsset;
        hintText.fontSize = hintFontSize;
        hintText.fontStyle = FontStyles.Bold;
        hintText.alignment = TextAlignmentOptions.Center;
        hintText.raycastTarget = false;
        return true;
    }
}