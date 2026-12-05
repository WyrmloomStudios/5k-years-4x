using System.Collections;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class MarchDetailUI : MonoBehaviour {

    [Header("References")]
    [SerializeField] public Image commanderPortraitImage;
    [Tooltip("Both bars need Image Type = Filled — the HP ratio drives fillAmount directly, so their rects never change size.")]
    [SerializeField] public Image commanderHealthBar;
    [SerializeField] public Image commanderHealthBarCatchup;
    [SerializeField] public Image marchRageBar;
    [SerializeField] public GameObject marchRageBarGroup;

    [Header("Skills")]
    [Tooltip("Own marches only. Optional.")]
    [SerializeField] private SkillCastButton skillCastButton;
    [Tooltip("Flashes the skill's name when this army casts. Optional.")]
    [SerializeField] private TextMeshProUGUI skillCastText;
    [SerializeField] private float skillCastTextSeconds = 1.5f;

    [Header("Info line")]
    [Tooltip("Optional. Built under the health bar at runtime when left empty.")]
    [SerializeField] private TextMeshProUGUI infoText;
    [SerializeField] private float infoFontSize = 40f;
    [SerializeField] private float infoHeight = 56f;
    [SerializeField] private float infoGap = 6f;

    [Header("Settings")]
    [SerializeField] private float delayBeforeDrain = 1.0f;
    [SerializeField] private float catchUpSpeed = 5f;

    [Header("Health Colors")]
    [SerializeField] private float woundedThreshold = 0.6f;
    [SerializeField] private float criticalThreshold = 0.3f;
    [SerializeField] private Color healthyColor = new Color(0.30f, 0.85f, 0.35f, 1f);
    [SerializeField] private Color woundedColor = new Color(0.95f, 0.80f, 0.20f, 1f);
    [SerializeField] private Color criticalColor = new Color(0.90f, 0.25f, 0.20f, 1f);

    private const float CatchUpEpsilon = 0.001f;

    private float targetHpRatio = 1f;
    private float currentCatchUpRatio = 1f;
    private float drainAtTime;
    private Coroutine skillCastTextRoutine;

    public void SetInfoLine(string text) {
        bool show = !string.IsNullOrEmpty(text);
        if (show) BuildInfoLineIfMissing();
        if (infoText == null) return;
        if (infoText.gameObject.activeSelf != show) infoText.gameObject.SetActive(show);
        if (!show) return;
        if (infoText.text != text) infoText.text = text;
    }

    public TextMeshProUGUI BuildInfoLineIfMissing() {
        if (infoText != null || commanderHealthBar == null) return infoText;
        RectTransform bar = commanderHealthBar.rectTransform;
        GameObject lineObject = new GameObject("InfoLine", typeof(RectTransform));
        lineObject.layer = bar.gameObject.layer;
        lineObject.transform.SetParent(bar.parent, false);
        RectTransform lineRect = lineObject.GetComponent<RectTransform>();
        lineRect.anchorMin = bar.anchorMin;
        lineRect.anchorMax = bar.anchorMax;
        lineRect.pivot = new Vector2(0.5f, 1f);
        float barBottom = bar.anchoredPosition.y - bar.rect.height * bar.pivot.y;
        lineRect.anchoredPosition = new Vector2(bar.anchoredPosition.x, barBottom - infoGap);
        lineRect.sizeDelta = new Vector2(bar.rect.width * 1.5f, infoHeight);

        TextMeshProUGUI text = lineObject.AddComponent<TextMeshProUGUI>();
        text.font = skillCastText != null ? skillCastText.font : TMP_Settings.defaultFontAsset;
        text.fontSize = infoFontSize;
        text.fontStyle = FontStyles.Bold;
        text.alignment = TextAlignmentOptions.Top;
        text.textWrappingMode = TextWrappingModes.NoWrap;
        text.overflowMode = TextOverflowModes.Overflow;
        text.raycastTarget = false;
        text.color = new Color(0.95f, 0.93f, 0.86f, 1f);
        if (Application.isPlaying) {
            text.outlineWidth = 0.22f;
            text.outlineColor = new Color32(0, 0, 0, 220);
        }
        infoText = text;
        return infoText;
    }

    public void SetPortrait(Sprite portrait) {
        if (portrait != null) commanderPortraitImage.sprite = portrait;
    }

    public void SetCommander(KingdomCommander commander) {
        SetPortrait(commander.GetCommanderPortrait());
        ResetHealth();
    }

    public void SetCommanderIcon(string marchIconKey) {
        ResetHealth();
        if (string.IsNullOrEmpty(marchIconKey)) return;

        AddressableLoader.For(gameObject).LoadSprite(
            marchIconKey,
            SetPortrait,
            "commanderPortrait");
    }

    public void SetEffects(CombatantEffect[] effects) {
        CombatantEffectStrip strip = GetComponent<CombatantEffectStrip>();
        if (strip == null) {
            if (effects == null || effects.Length == 0 || commanderHealthBar == null) return;
            strip = gameObject.AddComponent<CombatantEffectStrip>();
            strip.Build(commanderHealthBar.rectTransform, skillCastText != null ? skillCastText.font : TMP_Settings.defaultFontAsset);
        }
        strip.Show(effects);
    }

    public void ResetHealth() {
        targetHpRatio = 1f;
        currentCatchUpRatio = 1f;
        drainAtTime = 0f;
        commanderHealthBar.fillAmount = 1f;
        commanderHealthBarCatchup.fillAmount = 1f;
        ApplyHealthColor();
        SetRage(0, 1);
    }

    public void SetCombat(bool inCombat) {
        if (marchRageBarGroup != null) marchRageBarGroup.SetActive(inCombat);
        if (skillCastButton != null) skillCastButton.SetInCombat(inCombat);
        if (!inCombat) SetRage(0, 1);
    }

    public void SetRage(float rage, float maxRage) {
        if (skillCastButton != null) skillCastButton.SetRage(rage);
        if (marchRageBar == null) return;

        marchRageBar.fillAmount = maxRage > 0f ? Mathf.Clamp01(rage / maxRage) : 0f;
    }

    public void ConfigureSkills(string marchId, KingdomCommander commander, bool isOwn) {
        if (skillCastButton == null) return;
        skillCastButton.Configure(isOwn ? marchId : null, isOwn ? commander : null);
    }

    public void ShowSkillCast(BattleSkillCastEntry cast) {
        if (skillCastButton != null) skillCastButton.OnCast(cast);
        if (skillCastText == null || cast == null) return;

        if (skillCastTextRoutine != null) StopCoroutine(skillCastTextRoutine);
        skillCastTextRoutine = StartCoroutine(FlashSkillName(cast.skillName));
    }

    public void OnSkillCastRejected(string error) {
        if (skillCastButton != null) skillCastButton.OnRejected(error);
    }

    private IEnumerator FlashSkillName(string skillName) {
        skillCastText.text = skillName;
        skillCastText.gameObject.SetActive(true);
        yield return new WaitForSeconds(skillCastTextSeconds);
        skillCastText.gameObject.SetActive(false);
        skillCastTextRoutine = null;
    }

    public void TakeDamage(float currentHp, float maxHp) {
        bool wasSettled = Mathf.Abs(currentCatchUpRatio - targetHpRatio) <= CatchUpEpsilon;

        targetHpRatio = maxHp > 0f ? Mathf.Clamp01(currentHp / maxHp) : 0f;
        commanderHealthBar.fillAmount = targetHpRatio;
        ApplyHealthColor();

        if (wasSettled) drainAtTime = Time.time + delayBeforeDrain;
    }

    private void ApplyHealthColor() {
        if (commanderHealthBar == null) return;

        if (targetHpRatio < criticalThreshold) commanderHealthBar.color = criticalColor;
        else if (targetHpRatio < woundedThreshold) commanderHealthBar.color = woundedColor;
        else commanderHealthBar.color = healthyColor;
    }

    private void Update() {
        if (Time.time < drainAtTime) return;

        float remaining = Mathf.Abs(currentCatchUpRatio - targetHpRatio);
        if (remaining <= CatchUpEpsilon) return;

        currentCatchUpRatio = Mathf.Lerp(
            currentCatchUpRatio, targetHpRatio, Time.deltaTime * catchUpSpeed);

        if (Mathf.Abs(currentCatchUpRatio - targetHpRatio) <= CatchUpEpsilon)
            currentCatchUpRatio = targetHpRatio;

        commanderHealthBarCatchup.fillAmount = currentCatchUpRatio;
    }
}
