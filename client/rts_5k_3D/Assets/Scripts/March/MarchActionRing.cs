using System;
using System.Collections;
using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class MarchActionRing : MonoBehaviour
{
    [Header("Layout")]
    [SerializeField] private RectTransform ring;
    [SerializeField] private float arcCenterDegrees = 0f;
    [SerializeField] private float radius = 120f;
    [SerializeField] private float buttonSize = 72f;
    [SerializeField] private float buttonGap = 14f;
    [SerializeField] private float buttonFontSize = 14f;

    [Header("Emote Column")]
    [SerializeField] private Vector2 emoteChipSize = new Vector2(104f, 40f);
    [SerializeField] private float emoteGap = 8f;
    [SerializeField] private float emoteColumnGap = 16f;
    [SerializeField] private float emoteFontSize = 18f;

    [Header("Actions")]
    [SerializeField] private Button recallButton;
    [SerializeField] private Button formationButton;
    [SerializeField] private Image formationBackground;
    [SerializeField] private TextMeshProUGUI formationLabel;
    [SerializeField] private Button stanceButton;
    [SerializeField] private Image stanceBackground;
    [SerializeField] private TextMeshProUGUI stanceLabel;
    [SerializeField] private Button emoteButton;
    [SerializeField] private Image emoteBackground;

    [Header("Emotes")]
    [SerializeField] private RectTransform emoteArc;
    [SerializeField] private Button emoteTemplate;

    [Header("Status")]
    [SerializeField] private TextMeshProUGUI statusText;
    [SerializeField] private float statusFlashSeconds = 1.6f;
    [SerializeField] private float pendingTimeoutSeconds = 3f;
    [SerializeField] private float emoteCooldownSeconds = 3f;

    [Header("Look")]
    [SerializeField] private Color idleColor = new Color(0.106f, 0.125f, 0.161f, 0.92f);
    [SerializeField] private Color activeColor = new Color(0.35f, 0.24f, 0.1f, 0.95f);

    private const string Blockade = "blockade";
    private const string NormalStance = "normal";

    private readonly List<Button> visibleActions = new List<Button>();
    private readonly List<Button> laidOutActions = new List<Button>();
    private MarchMarker bound;
    private bool subscribed;
    private bool formationPending;
    private string offeredFormation;
    private float formationPendingSince;
    private bool requestInFlight;
    private float emoteReadyAt;
    private Coroutine statusRoutine;
    private RectTransform rootRect;
    private Canvas canvas;
    private Camera worldCamera;
    private readonly List<Button> emoteChips = new List<Button>();
    private bool layoutDirty = true;

    private void OnValidate() => layoutDirty = true;

    private void Awake()
    {
        rootRect = (RectTransform)transform;
        Canvas parentCanvas = GetComponentInParent<Canvas>();
        canvas = parentCanvas != null ? parentCanvas.rootCanvas : null;
        recallButton.onClick.AddListener(OnRecallClicked);
        formationButton.onClick.AddListener(OnFormationClicked);
        stanceButton.onClick.AddListener(OnStanceClicked);
        emoteButton.onClick.AddListener(OnEmoteClicked);
        BuildEmoteChips();
        ring.gameObject.SetActive(false);
        emoteArc.gameObject.SetActive(false);
        if (statusText != null) statusText.gameObject.SetActive(false);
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
        Unbind();
    }

    private void TrySubscribe()
    {
        if (subscribed || SelectionManager.Instance == null) return;
        SelectionManager.Instance.OnSelectionChanged += OnSelectionChanged;
        subscribed = true;
        OnSelectionChanged(SelectionManager.Instance.Current);
    }

    private void OnSelectionChanged(Selectable selected)
    {
        Unbind();
        MarchMarker marker = selected != null ? selected.GetComponent<MarchMarker>() : null;
        if (marker != null && marker.IsOwnMarch)
        {
            bound = marker;
            bound.FormationChanged += OnFormationChanged;
        }
        formationPending = false;
        emoteArc.gameObject.SetActive(false);
        laidOutActions.Clear();
        if (bound == null) ring.gameObject.SetActive(false);
    }

    private void Unbind()
    {
        if (bound != null) bound.FormationChanged -= OnFormationChanged;
        bound = null;
    }

    private void OnFormationChanged(FormationState state) => formationPending = false;

    private void LateUpdate()
    {
        if (bound != null) Refresh();
    }

    private void PositionBeforeRender()
    {
        if (this == null) return;
        if (bound == null)
        {
            if (ring.gameObject.activeSelf) ring.gameObject.SetActive(false);
            return;
        }
        FollowMarch();
    }

    private bool FollowMarch()
    {
        if (worldCamera == null) worldCamera = Camera.main;
        if (worldCamera == null) return false;
        bool onScreen = UIUtils.AnchorToWorld(ring, rootRect, canvas, worldCamera, bound.transform.position, Vector2.zero);
        if (ring.gameObject.activeSelf != onScreen) ring.gameObject.SetActive(onScreen);
        return onScreen;
    }

    private void Refresh()
    {
        if (formationPending && Time.unscaledTime - formationPendingSince > pendingTimeoutSeconds) formationPending = false;

        string status = bound.Data != null ? bound.Data.status : null;
        bool holding = status == "holding";
        bool blockading = bound.Data != null && bound.Data.stance == Blockade;
        DateTime now = ServerClock.UtcNow;
        FormationState state = bound.FormationState;
        string phase = state.PhaseAt(now);
        offeredFormation = OfferedFormation(state, phase);
        bool ourFormation = offeredFormation != null && state.Key == offeredFormation && phase != FormationState.None;
        bool wedge = offeredFormation == MarchMarker.Wedge;

        visibleActions.Clear();
        if (status != "returning" && status != "broken") visibleActions.Add(recallButton);
        if (offeredFormation != null) visibleActions.Add(formationButton);
        if (holding || blockading) visibleActions.Add(stanceButton);
        visibleActions.Add(emoteButton);
        if (layoutDirty || !SameActions()) LayOutActions();

        recallButton.interactable = !requestInFlight;

        int seconds = Mathf.CeilToInt(state.SecondsLeftAt(now));
        string formationText = phase switch
        {
            FormationState.Forming => $"FORMING\n{seconds}s",
            FormationState.Formed => wedge ? "BREAK\nWEDGE" : "BREAK\nWALL",
            FormationState.Unforming => $"BREAKING\n{seconds}s",
            _ => wedge ? "WEDGE" : "SPEAR\nWALL",
        };
        if (formationLabel.text != formationText) formationLabel.text = formationText;
        formationBackground.color = ourFormation ? activeColor : idleColor;
        bool haltRequired = !FormationRules.HoldsWhileMoving(offeredFormation) && (bound.IsMoving || bound.IsAwaitingDeparture);
        bool formationBusy = phase == FormationState.Unforming || haltRequired;
        formationButton.interactable = !formationPending && !requestInFlight && !formationBusy;

        string stanceText = blockading ? "END\nBLOCKADE" : "BLOCKADE";
        if (stanceLabel.text != stanceText) stanceLabel.text = stanceText;
        stanceBackground.color = blockading ? activeColor : idleColor;
        stanceButton.interactable = holding && !requestInFlight;

        bool emoteOpen = emoteArc.gameObject.activeSelf;
        emoteBackground.color = emoteOpen ? activeColor : idleColor;
        emoteButton.interactable = Time.unscaledTime >= emoteReadyAt;
    }

    private string OfferedFormation(FormationState state, string phase)
    {
        if (phase != FormationState.None && FormationRules.TryGet(state.Key, out _)) return state.Key;
        if (bound.CanForm(MarchMarker.SpearWall)) return MarchMarker.SpearWall;
        if (bound.CanForm(MarchMarker.Wedge)) return MarchMarker.Wedge;
        return null;
    }

    private bool SameActions()
    {
        if (visibleActions.Count != laidOutActions.Count) return false;
        for (int index = 0; index < visibleActions.Count; index++)
            if (visibleActions[index] != laidOutActions[index]) return false;
        return true;
    }

    private void LayOutActions()
    {
        foreach (Button action in new[] { recallButton, formationButton, stanceButton, emoteButton })
        {
            bool shown = visibleActions.Contains(action);
            if (action.gameObject.activeSelf != shown) action.gameObject.SetActive(shown);
        }
        float stepDegrees = ChordStepDegrees(buttonSize + buttonGap, radius);
        for (int index = 0; index < visibleActions.Count; index++)
        {
            RectTransform actionRect = (RectTransform)visibleActions[index].transform;
            actionRect.sizeDelta = new Vector2(buttonSize, buttonSize);
            actionRect.anchoredPosition = ArcPosition(index, visibleActions.Count, arcCenterDegrees, radius, stepDegrees);
            foreach (TextMeshProUGUI label in actionRect.GetComponentsInChildren<TextMeshProUGUI>(true))
                label.fontSize = buttonFontSize;
            foreach (Image image in actionRect.GetComponentsInChildren<Image>(true))
                KeepCircular(image, buttonSize);
        }
        laidOutActions.Clear();
        laidOutActions.AddRange(visibleActions);
        LayOutEmoteColumn();
        layoutDirty = false;
    }

    private void LayOutEmoteColumn()
    {
        float centerRadians = arcCenterDegrees * Mathf.Deg2Rad;
        Vector2 outward = new Vector2(Mathf.Cos(centerRadians), Mathf.Sin(centerRadians));
        float reach = radius + buttonSize * 0.5f + emoteColumnGap + emoteChipSize.x * 0.5f;
        Vector2 columnCenter = outward * reach;
        float pitch = emoteChipSize.y + emoteGap;
        for (int index = 0; index < emoteChips.Count; index++)
        {
            RectTransform chipRect = (RectTransform)emoteChips[index].transform;
            chipRect.sizeDelta = emoteChipSize;
            chipRect.anchoredPosition = columnCenter + new Vector2(0f, pitch * ((emoteChips.Count - 1) * 0.5f - index));
            foreach (TextMeshProUGUI label in chipRect.GetComponentsInChildren<TextMeshProUGUI>(true))
                label.fontSize = emoteFontSize;
        }
    }

    private static void KeepCircular(Image image, float parentSize)
    {
        if (image.type != Image.Type.Sliced || image.sprite == null || image.sprite.border.x <= 0f) return;
        RectTransform imageRect = image.rectTransform;
        float diameter = parentSize + imageRect.offsetMax.x - imageRect.offsetMin.x;
        if (diameter > 0f) image.pixelsPerUnitMultiplier = image.sprite.border.x / (diameter * 0.5f);
    }

    private static float ChordStepDegrees(float spacing, float arcRadius)
    {
        if (arcRadius <= 0f) return 0f;
        float halfChord = Mathf.Clamp(spacing / (2f * arcRadius), 0f, 1f);
        return 2f * Mathf.Asin(halfChord) * Mathf.Rad2Deg;
    }

    private static Vector2 ArcPosition(int index, int count, float centerDegrees, float arcRadius, float stepDegrees)
    {
        float degrees = centerDegrees + stepDegrees * ((count - 1) * 0.5f - index);
        float radians = degrees * Mathf.Deg2Rad;
        return new Vector2(Mathf.Cos(radians), Mathf.Sin(radians)) * arcRadius;
    }

    private void BuildEmoteChips()
    {
        emoteTemplate.gameObject.SetActive(false);
        string[] keys = MarchEmotes.Keys;
        for (int index = 0; index < keys.Length; index++)
        {
            Button chip = Instantiate(emoteTemplate, emoteArc);
            chip.gameObject.name = $"Emote_{keys[index]}";
            chip.gameObject.SetActive(true);
            emoteChips.Add(chip);
            TextMeshProUGUI chipLabel = chip.GetComponentInChildren<TextMeshProUGUI>(true);
            if (chipLabel != null) chipLabel.text = MarchEmotes.Label(keys[index]);
            string emote = keys[index];
            chip.onClick.AddListener(() => SendEmote(emote));
        }
    }

    private async void OnRecallClicked()
    {
        if (bound == null || requestInFlight) return;
        string marchId = bound.MarchId;
        requestInFlight = true;
        try
        {
            await ApiClient.Instance.Post($"/marches/{marchId}/recall", new { });
            if (this != null && bound != null && bound.MarchId == marchId) SelectionManager.Instance?.Deselect();
        }
        catch (Exception exception)
        {
            if (this != null) FlashStatus(exception.Message.Contains("INVALID_STATUS") ? "Can't recall right now" : "Could not recall");
            Debug.LogWarning($"[MarchActionRing] Recall refused for {marchId}: {exception.Message}");
        }
        finally
        {
            requestInFlight = false;
        }
    }

    private async void OnFormationClicked()
    {
        if (bound == null || formationPending || requestInFlight || offeredFormation == null) return;
        bool mobile = FormationRules.HoldsWhileMoving(offeredFormation);
        if (!mobile && (bound.IsMoving || bound.IsAwaitingDeparture))
        {
            FlashStatus("Halt the army first");
            return;
        }
        string phase = bound.FormationPhase;
        if (phase == FormationState.Unforming) return;

        string marchId = bound.MarchId;
        string formation = offeredFormation;
        bool raising = phase == FormationState.None;
        string next = raising ? formation : MarchMarker.NoFormation;
        float? facing = raising && !mobile ? FacingTowardEnemy(bound) : null;
        formationPending = true;
        formationPendingSince = Time.unscaledTime;
        try
        {
            if (facing.HasValue)
                await ApiClient.Instance.Post($"/marches/{marchId}/formation", new { formation = next, facing = facing.Value });
            else
                await ApiClient.Instance.Post($"/marches/{marchId}/formation", new { formation = next });
        }
        catch (Exception exception)
        {
            formationPending = false;
            if (this != null) FlashStatus(FormationRefusal(exception.Message, formation));
            Debug.LogWarning($"[MarchActionRing] {next} refused for {marchId}: {exception.Message}");
        }
    }

    private async void OnStanceClicked()
    {
        if (bound == null || requestInFlight || bound.Data == null) return;
        if (bound.Data.status != "holding")
        {
            FlashStatus("Halt the army first");
            return;
        }
        string marchId = bound.MarchId;
        string next = bound.Data.stance == Blockade ? NormalStance : Blockade;
        requestInFlight = true;
        try
        {
            await ApiClient.Instance.Post($"/marches/{marchId}/stance", new { stance = next });
        }
        catch (Exception exception)
        {
            if (this != null) FlashStatus(exception.Message.Contains("INVALID_STATUS") ? "Halt the army first" : "Could not change stance");
            Debug.LogWarning($"[MarchActionRing] Stance {next} refused for {marchId}: {exception.Message}");
        }
        finally
        {
            requestInFlight = false;
        }
    }

    private void OnEmoteClicked()
    {
        if (bound == null) return;
        emoteArc.gameObject.SetActive(!emoteArc.gameObject.activeSelf);
    }

    private async void SendEmote(string emote)
    {
        emoteArc.gameObject.SetActive(false);
        if (bound == null || Time.unscaledTime < emoteReadyAt) return;
        string marchId = bound.MarchId;
        emoteReadyAt = Time.unscaledTime + emoteCooldownSeconds;
        try
        {
            await ApiClient.Instance.Post($"/marches/{marchId}/emote", new { emote });
        }
        catch (Exception exception)
        {
            if (this != null) FlashStatus(exception.Message.Contains("EMOTE_COOLDOWN") ? "Wait a moment" : "Could not send emote");
            Debug.LogWarning($"[MarchActionRing] Emote {emote} refused for {marchId}: {exception.Message}");
        }
    }

    private static float? FacingTowardEnemy(MarchMarker marker)
    {
        Combatant combatant = marker.GetComponent<Combatant>();
        WorldMapManager map = WorldMapManager.Instance;
        if (combatant == null || map == null || !combatant.InCombat) return null;
        Combatant enemy = combatant.NearestOpponent();
        if (enemy == null) return null;
        Vector2 from = map.WorldPosToCoordFloat(marker.transform.position);
        Vector2 to = map.WorldPosToCoordFloat(enemy.transform.position);
        Vector2 direction = to - from;
        if (direction.sqrMagnitude < 0.0001f) return null;
        return Mathf.Atan2(direction.y, direction.x);
    }

    private static string FormationRefusal(string error, string formation)
    {
        if (string.IsNullOrEmpty(error)) return "Could not change formation";
        if (error.Contains("MARCH_MOVING") || error.Contains("INVALID_STATUS")) return "Halt the army first";
        if (error.Contains("FORMATION_NOT_AVAILABLE")) return formation == MarchMarker.Wedge ? "Needs cavalry" : "Needs spearmen";
        if (error.Contains("FORMATION_BUSY")) return "Formation still changing";
        return "Could not change formation";
    }

    private void FlashStatus(string message)
    {
        if (statusText == null) return;
        if (statusRoutine != null) StopCoroutine(statusRoutine);
        statusRoutine = StartCoroutine(Flash(message));
    }

    private IEnumerator Flash(string message)
    {
        statusText.text = message;
        statusText.gameObject.SetActive(true);
        yield return new WaitForSecondsRealtime(statusFlashSeconds);
        statusText.gameObject.SetActive(false);
        statusRoutine = null;
    }
}
