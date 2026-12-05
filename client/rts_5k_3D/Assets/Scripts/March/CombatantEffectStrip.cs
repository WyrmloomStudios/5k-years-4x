using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class CombatantEffectStrip : MonoBehaviour
{
    [SerializeField] private float iconSize = 72f;
    [SerializeField] private float iconGap = 8f;
    [SerializeField] private float barGap = 10f;
    [SerializeField] private int maxIcons = 5;

    private readonly List<EffectIconView> icons = new List<EffectIconView>();
    private RectTransform row;
    private TextMeshProUGUI overflow;
    private TMP_FontAsset font;
    private CombatantEffect[] effects = System.Array.Empty<CombatantEffect>();
    private float nextTickAt;

    public void Build(RectTransform anchorBar, TMP_FontAsset labelFont)
    {
        if (row != null || anchorBar == null) return;
        font = labelFont;

        GameObject rowObject = new GameObject("EffectStrip", typeof(RectTransform));
        rowObject.layer = anchorBar.gameObject.layer;
        rowObject.transform.SetParent(anchorBar.parent, false);
        row = rowObject.GetComponent<RectTransform>();
        row.anchorMin = anchorBar.anchorMin;
        row.anchorMax = anchorBar.anchorMax;
        row.pivot = new Vector2(0.5f, 0f);
        float barTop = anchorBar.anchoredPosition.y + anchorBar.rect.height * (1f - anchorBar.pivot.y);
        row.anchoredPosition = new Vector2(anchorBar.anchoredPosition.x, barTop + barGap);
        row.sizeDelta = new Vector2((iconSize + iconGap) * (maxIcons + 1), iconSize);

        HorizontalLayoutGroup layout = rowObject.AddComponent<HorizontalLayoutGroup>();
        layout.spacing = iconGap;
        layout.childAlignment = TextAnchor.MiddleCenter;
        layout.childControlWidth = false;
        layout.childControlHeight = false;
        layout.childForceExpandWidth = false;
        layout.childForceExpandHeight = false;

        GameObject overflowObject = new GameObject("Overflow", typeof(RectTransform));
        overflowObject.layer = rowObject.layer;
        overflowObject.transform.SetParent(row, false);
        overflowObject.GetComponent<RectTransform>().sizeDelta = new Vector2(iconSize, iconSize);
        overflow = overflowObject.AddComponent<TextMeshProUGUI>();
        overflow.font = font != null ? font : TMP_Settings.defaultFontAsset;
        overflow.fontSize = iconSize * 0.45f;
        overflow.fontStyle = FontStyles.Bold;
        overflow.alignment = TextAlignmentOptions.Center;
        overflow.color = new Color(0.95f, 0.93f, 0.86f, 1f);
        overflow.raycastTarget = false;
        overflowObject.SetActive(false);

        rowObject.SetActive(false);
    }

    public void Show(CombatantEffect[] next)
    {
        effects = next ?? System.Array.Empty<CombatantEffect>();
        if (row == null) return;

        long now = ServerClock.UtcNowEpochMs;
        int shown = Mathf.Min(effects.Length, maxIcons);
        while (icons.Count < shown)
        {
            EffectIconView icon = EffectIconView.Build(row, iconSize, font);
            icon.transform.SetSiblingIndex(icons.Count);
            icons.Add(icon);
        }
        for (int index = 0; index < icons.Count; index++)
        {
            bool active = index < shown;
            if (icons[index].gameObject.activeSelf != active) icons[index].gameObject.SetActive(active);
            if (active) icons[index].Bind(effects[index], now);
        }

        int hidden = effects.Length - shown;
        overflow.gameObject.SetActive(hidden > 0);
        if (hidden > 0)
        {
            overflow.text = $"+{hidden}";
            overflow.transform.SetAsLastSibling();
        }
        row.gameObject.SetActive(effects.Length > 0);
    }

    private void Update()
    {
        if (row == null || effects.Length == 0 || Time.unscaledTime < nextTickAt) return;
        nextTickAt = Time.unscaledTime + 0.1f;
        long now = ServerClock.UtcNowEpochMs;
        foreach (EffectIconView icon in icons)
            if (icon.gameObject.activeSelf) icon.Tick(now);
    }
}
