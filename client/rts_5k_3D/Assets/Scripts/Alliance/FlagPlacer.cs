using System;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UIElements;

public class FlagPlacer : MonoBehaviour
{
    public static bool IsPlacing { get; private set; }

    public static event Action<string> PlacementFailed;
    public static event Action<AllianceBuildingData> Placed;

    [SerializeField] private Color ghostTint = new Color(0.78f, 0.56f, 0.25f, 0.6f);
    [SerializeField] private Color ghostInvalidTint = new Color(0.95f, 0.3f, 0.25f, 0.6f);

    private readonly System.Collections.Generic.List<Material> ghostMaterials = new System.Collections.Generic.List<Material>();
    private bool ghostValid = true;
    private string buildingType = "flag";
    private AllianceTerritoryOverlay ghostTerritory;
    private Label bannerHint;
    private string defaultHint;
    private GameObject ghost;
    private GameObject banner;
    private VisualElement bannerPanel;
    private Label bannerError;
    private Camera cam;
    private bool submitting;
    private Vector2Int hoveredCoord;

    public void Begin(GameObject prefab, PanelSettings hudPanelSettings, VisualTreeAsset bannerTree, Vector2Int? startCoord = null, string type = "flag")
    {
        buildingType = type;
        Cancel();
        if (prefab == null)
        {
            Debug.LogError("[FlagPlacer] No flag prefab assigned; run Tools/5KYears/Install Alliance Buildings.");
            return;
        }
        cam = Camera.main;
        ghost = Instantiate(prefab);
        ghost.name = "FlagPlacementGhost";
        foreach (Collider collider in ghost.GetComponentsInChildren<Collider>()) collider.enabled = false;
        foreach (MonoBehaviour behaviour in ghost.GetComponentsInChildren<MonoBehaviour>()) behaviour.enabled = false;
        ghostMaterials.Clear();
        foreach (Renderer renderer in ghost.GetComponentsInChildren<Renderer>()) ghostMaterials.AddRange(renderer.materials);
        ghostValid = true;
        TintGhost(ghostTint);
        GameObject territoryObject = new GameObject("GhostTerritory");
        territoryObject.transform.SetParent(ghost.transform, false);
        ghostTerritory = territoryObject.AddComponent<AllianceTerritoryOverlay>();
        RefreshGhostTerritory();
        if (startCoord.HasValue && WorldMapManager.Instance != null)
        {
            hoveredCoord = startCoord.Value;
            ghost.transform.position = WorldMapManager.Instance.CoordToWorldPos(hoveredCoord.x, hoveredCoord.y);
        }
        IsPlacing = true;
        SelectionManager.Instance?.Deselect();
        ShowBanner(hudPanelSettings, bannerTree);
    }

    private void TintGhost(Color tint)
    {
        foreach (Material material in ghostMaterials)
        {
            if (material == null) continue;
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", tint);
            else if (material.HasProperty("_Color")) material.color = tint;
        }
    }

    private void RefreshGhostTerritory()
    {
        if (ghostTerritory == null || AllianceBuildingManager.Instance == null) return;
        float halfExtent = AllianceBuildingManager.Instance.TilesToWorld(AllianceBuildingManager.Instance.FlagTerritoryRadius);
        Color border = ghostValid ? new Color(0.35f, 0.9f, 0.4f, 0.95f) : new Color(0.95f, 0.3f, 0.25f, 0.95f);
        ghostTerritory.Configure(halfExtent, border);
    }

    private void SetGhostVerdict(AllianceBuildingManager.PlacementVerdict verdict)
    {
        bool valid = verdict == AllianceBuildingManager.PlacementVerdict.Valid;
        if (ghostValid != valid)
        {
            TintGhost(valid ? ghostTint : ghostInvalidTint);
            ghostValid = valid;
            RefreshGhostTerritory();
        }
        ghostValid = valid;
        if (bannerHint == null) return;
        switch (verdict)
        {
            case AllianceBuildingManager.PlacementVerdict.InsideTerritory:
                bannerHint.text = "Cannot build inside another flag's territory.";
                break;
            case AllianceBuildingManager.PlacementVerdict.NotConnected:
                bannerHint.text = "Must touch your alliance's existing territory.";
                break;
            default:
                bannerHint.text = defaultHint;
                break;
        }
    }

    public void Cancel()
    {
        if (ghost != null) Destroy(ghost);
        ghost = null;
        ghostTerritory = null;
        ghostMaterials.Clear();
        bannerHint = null;
        if (banner != null) Destroy(banner);
        banner = null;
        bannerPanel = null;
        bannerError = null;
        IsPlacing = false;
        submitting = false;
    }

    private void ShowBanner(PanelSettings hudPanelSettings, VisualTreeAsset bannerTree)
    {
        if (hudPanelSettings == null || bannerTree == null) return;
        banner = new GameObject("FlagPlacementBanner");
        banner.transform.SetParent(transform, false);
        UIDocument document = banner.AddComponent<UIDocument>();
        document.panelSettings = hudPanelSettings;
        document.visualTreeAsset = bannerTree;
        document.sortingOrder = 20;
        VisualElement root = document.rootVisualElement;
        if (root == null) return;
        root.pickingMode = PickingMode.Ignore;
        root.Query<VisualElement>().ForEach(element => element.pickingMode = PickingMode.Ignore);
        bannerPanel = root.Q<VisualElement>("banner");
        bannerError = root.Q<Label>("error");
        bannerHint = root.Q<Label>("hint");
        defaultHint = bannerHint != null ? bannerHint.text : string.Empty;
        if (bannerError != null) bannerError.enableRichText = false;
    }

    private void ShowBannerError(string message)
    {
        if (bannerPanel == null || bannerError == null) return;
        bannerError.text = message ?? string.Empty;
        bannerPanel.EnableInClassList("failed", !string.IsNullOrEmpty(message));
    }

    private void OnDisable()
    {
        Cancel();
    }

    private void Update()
    {
        if (!IsPlacing || ghost == null) return;
        if (cam == null) cam = Camera.main;
        if (cam == null) return;

        Keyboard keyboard = Keyboard.current;
        bool cancelPressed =
            (keyboard != null && keyboard.escapeKey.wasPressedThisFrame)
            || (Mouse.current != null && Mouse.current.rightButton.wasPressedThisFrame);
        if (cancelPressed)
        {
            Cancel();
            return;
        }

        Vector2 pointerPosition;
        bool confirmPressed;
        if (Touchscreen.current != null
            && (Touchscreen.current.primaryTouch.press.isPressed || Touchscreen.current.primaryTouch.press.wasReleasedThisFrame))
        {
            pointerPosition = Touchscreen.current.primaryTouch.position.ReadValue();
            confirmPressed = Touchscreen.current.primaryTouch.press.wasReleasedThisFrame;
        }
        else if (Mouse.current != null)
        {
            pointerPosition = Mouse.current.position.ReadValue();
            confirmPressed = Mouse.current.leftButton.wasPressedThisFrame;
        }
        else
        {
            return;
        }

        if (WorldMapManager.Instance == null || !WorldMapManager.Instance.TryRaycastGround(pointerPosition, out Vector3 ground)) return;
        hoveredCoord = WorldMapManager.Instance.WorldPosToCoord(ground);
        ghost.transform.position = WorldMapManager.Instance.CoordToWorldPos(hoveredCoord.x, hoveredCoord.y);
        SetGhostVerdict(AllianceBuildingManager.Instance == null
            ? AllianceBuildingManager.PlacementVerdict.Valid
            : AllianceBuildingManager.Instance.JudgePlacement(hoveredCoord));

        if (confirmPressed && !submitting && ghostValid && !SelectionManager.IsPointerOverUI(pointerPosition))
        {
            _ = Submit(hoveredCoord);
        }
    }

    private async System.Threading.Tasks.Task Submit(Vector2Int coord)
    {
        submitting = true;
        try
        {
            AllianceBuildingResponse response = await ApiClient.Instance.Post<AllianceBuildingResponse>(
                "/alliance-buildings",
                new { type = buildingType, mapX = coord.x, mapY = coord.y });
            Debug.Log($"[FlagPlacer] Placed flag at ({coord.x}, {coord.y})");
            Placed?.Invoke(response?.building);
            Cancel();
        }
        catch (ApiException exception)
        {
            string message = Describe(exception);
            Debug.LogWarning($"[FlagPlacer] {exception.ErrorCode}: {message}");
            ShowBannerError(message);
            PlacementFailed?.Invoke(message);
            submitting = false;
        }
        catch (Exception exception)
        {
            Debug.LogError($"[FlagPlacer] Placement failed: {exception.Message}");
            ShowBannerError("Could not reach the server. Try again.");
            PlacementFailed?.Invoke("Could not reach the server. Try again.");
            submitting = false;
        }
    }

    private static string Describe(ApiException error)
    {
        switch (error.ErrorCode)
        {
            case "NOT_IN_ALLIANCE": return "You are not in an alliance.";
            case "INSUFFICIENT_RANK": return "Your rank can't place buildings.";
            case "TOO_CLOSE": return "Too close to a city, flag or another object.";
            case "NOT_CONNECTED": return "Must touch your alliance's existing territory.";
            case "INSIDE_TERRITORY": return "Cannot build inside another flag's territory.";
            case "POSITION_TAKEN": return "Something already stands there.";
            case "TOO_MANY_CONSTRUCTING": return "Finish building your other flags first.";
            case "BUILDING_LIMIT_REACHED": return "Your alliance has reached its flag limit.";
            default: return "That didn't work. Try again.";
        }
    }
}
