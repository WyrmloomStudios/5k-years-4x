using UnityEngine;
using TMPro;
using DG.Tweening;

public class DamagePopup : MonoBehaviour {
    [SerializeField] private TextMeshPro textMesh;

    [Header("Normal hits")]
    [SerializeField] private float riseDistance = 0.7f;
    [SerializeField] private float riseSeconds = 0.9f;
    [SerializeField] private float fadeOutSeconds = 0.2f;

    [Header("Crits")]
    [Tooltip("Scale the crit starts at before popping up to full size.")]
    [SerializeField] private float critPopStartScale = 0.3f;
    [SerializeField] private float critPopSeconds = 0.14f;
    [SerializeField] private float critHoldSeconds = 0.55f;
    [SerializeField] private float critFadeSeconds = 0.2f;

    private const float FADE_IN_DURATION = 0.08f;
    private const float CRIT_FONT_SCALE = 1.45f;
    private const float DOT_FONT_SCALE = 0.75f;
    private const float DOT_ALPHA = 0.8f;
    private const float OUTCOME_FONT_SCALE = 0.9f;
    private const float SHADOW_ALPHA = 0.85f;
    private static readonly Vector3 SHADOW_OFFSET = new Vector3(0.07f, -0.07f, 0.02f);
    private const float HEAVY_SIZE_SCALE = 1.25f;
    private const float HEAVY_FACE_DILATE = 0.12f;
    private const float HEAVY_OUTLINE_WIDTH = 0.22f;
    private static readonly Color HEAVY_OUTLINE_COLOR = new Color(0.05f, 0.03f, 0.02f, 1f);

    private Sequence activeSequence;
    private float baseFontSize;
    private Vector3 baseScale;
    private TextMeshPro shadowMesh;

    private void Awake() {
        MakeHeavy(textMesh);
        baseFontSize = textMesh.fontSize * HEAVY_SIZE_SCALE;
        baseScale = transform.localScale;
        shadowMesh = CreateShadow();
    }

    private static void MakeHeavy(TextMeshPro mesh) {
        ShaderUtilities.GetShaderPropertyIDs();
        mesh.verticalAlignment = VerticalAlignmentOptions.Middle;
        mesh.fontStyle |= FontStyles.Bold;
        mesh.characterSpacing = -2f;
        Material material = mesh.fontMaterial;
        material.EnableKeyword(ShaderUtilities.Keyword_Outline);
        material.SetFloat(ShaderUtilities.ID_FaceDilate, HEAVY_FACE_DILATE);
        material.SetFloat(ShaderUtilities.ID_OutlineWidth, HEAVY_OUTLINE_WIDTH);
        material.SetColor(ShaderUtilities.ID_OutlineColor, HEAVY_OUTLINE_COLOR);
        mesh.UpdateMeshPadding();
    }

    private TextMeshPro CreateShadow() {
        GameObject shadowObject = new GameObject("Shadow");
        shadowObject.layer = textMesh.gameObject.layer;
        shadowObject.transform.SetParent(textMesh.transform, false);
        shadowObject.transform.localPosition = SHADOW_OFFSET;

        TextMeshPro shadow = shadowObject.AddComponent<TextMeshPro>();
        shadow.font = textMesh.font;
        shadow.fontSharedMaterial = textMesh.fontSharedMaterial;
        shadow.fontSize = textMesh.fontSize;
        shadow.fontStyle = textMesh.fontStyle;
        shadow.characterSpacing = textMesh.characterSpacing;
        shadow.alignment = textMesh.alignment;
        shadow.textWrappingMode = textMesh.textWrappingMode;
        shadow.rectTransform.sizeDelta = textMesh.rectTransform.sizeDelta;
        shadow.color = Color.black;
        shadow.sortingOrder = textMesh.sortingOrder - 1;
        shadow.raycastTarget = false;
        shadow.UpdateMeshPadding();
        return shadow;
    }

    public void Play(Damage damage, Vector3 localOffset, float startDelay, System.Action<DamagePopup> onComplete) {
        bool isOutcome = !string.IsNullOrEmpty(damage.outcome);
        bool isDot = !string.IsNullOrEmpty(damage.dot);
        bool isCrit = damage.isCrit && !isOutcome;

        float fontScale = isCrit ? CRIT_FONT_SCALE : isDot ? DOT_FONT_SCALE : isOutcome ? OUTCOME_FONT_SCALE : 1f;
        float peakAlpha = isDot ? DOT_ALPHA : 1f;

        if (isCrit) {
            PlayCrit(damage.PopupText(), damage.PopupColor(), fontScale, localOffset, startDelay, onComplete);
            return;
        }
        PlayText(damage.PopupText(), damage.PopupColor(), fontScale, riseSeconds, riseDistance, peakAlpha, localOffset, startDelay, onComplete);
    }

    public void PlayText(string text, Color color, float fontScale, float riseDuration, Vector3 localOffset, float startDelay, System.Action<DamagePopup> onComplete) {
        PlayText(text, color, fontScale, riseDuration, riseDistance, 1f, localOffset, startDelay, onComplete);
    }

    public void PlayText(string text, Color color, float fontScale, float riseDuration, float riseDistance, Vector3 localOffset, float startDelay, System.Action<DamagePopup> onComplete) {
        PlayText(text, color, fontScale, riseDuration, riseDistance, 1f, localOffset, startDelay, onComplete);
    }

    private void PlayText(string text, Color color, float fontScale, float riseDuration, float riseDistance, float peakAlpha, Vector3 localOffset, float startDelay, System.Action<DamagePopup> onComplete) {
        Sequence sequence = Begin(text, color, fontScale, localOffset);

        sequence.Insert(0f, transform.DOLocalMoveY(riseDistance, riseDuration).SetRelative().SetEase(Ease.OutSine));
        sequence.Insert(0f, textMesh.DOFade(peakAlpha, FADE_IN_DURATION));
        sequence.Insert(0f, shadowMesh.DOFade(peakAlpha * SHADOW_ALPHA, FADE_IN_DURATION));
        float fadeOut = Mathf.Min(fadeOutSeconds, riseDuration);
        sequence.Insert(riseDuration - fadeOut, textMesh.DOFade(0f, fadeOut));
        sequence.Insert(riseDuration - fadeOut, shadowMesh.DOFade(0f, fadeOut));

        Finish(sequence, startDelay, onComplete);
    }

    private void PlayCrit(string text, Color color, float fontScale, Vector3 localOffset, float startDelay, System.Action<DamagePopup> onComplete) {
        Sequence sequence = Begin(text, color, fontScale, localOffset);
        transform.localScale = baseScale * critPopStartScale;

        float fadeStart = critPopSeconds + critHoldSeconds;
        sequence.Insert(0f, transform.DOScale(baseScale, critPopSeconds).SetEase(Ease.OutBack));
        sequence.Insert(0f, textMesh.DOFade(1f, FADE_IN_DURATION));
        sequence.Insert(0f, shadowMesh.DOFade(SHADOW_ALPHA, FADE_IN_DURATION));
        sequence.Insert(fadeStart, textMesh.DOFade(0f, critFadeSeconds));
        sequence.Insert(fadeStart, shadowMesh.DOFade(0f, critFadeSeconds));

        Finish(sequence, startDelay, onComplete);
    }

    private Sequence Begin(string text, Color color, float fontScale, Vector3 localOffset) {
        activeSequence?.Kill();

        transform.localPosition = localOffset;
        transform.localScale = baseScale;

        textMesh.text = text;
        textMesh.color = color;
        textMesh.fontSize = baseFontSize * fontScale;
        textMesh.alpha = 0f;
        shadowMesh.text = text;
        shadowMesh.fontSize = textMesh.fontSize;
        shadowMesh.alpha = 0f;

        activeSequence = DOTween.Sequence();
        return activeSequence;
    }

    private void Finish(Sequence sequence, float startDelay, System.Action<DamagePopup> onComplete) {
        if (startDelay > 0f) {
            sequence.PrependInterval(startDelay);
        }

        sequence.OnComplete(() => {
            activeSequence = null;
            onComplete?.Invoke(this);
        });
        sequence.SetLink(gameObject);
    }

    private void OnDisable() {
        KillActiveSequence();
    }

    private void OnDestroy() {
        KillActiveSequence();
    }

    private void KillActiveSequence() {
        Sequence sequenceToKill = activeSequence;
        activeSequence = null;
        sequenceToKill?.Kill();
    }
}
