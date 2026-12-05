using System.Collections.Generic;
using System.Text;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class SelectedMarchEffectsHud : MonoBehaviour
{
    [Header("Layout")]
    [SerializeField] private float width = 380f;
    [SerializeField] private float iconSize = 52f;
    [SerializeField] private float rowGap = 10f;
    [SerializeField] private float padding = 14f;
    [SerializeField] private float titleFontSize = 24f;
    [SerializeField] private float lineFontSize = 20f;

    [Header("Colors")]
    [SerializeField] private Color panelColor = new Color(0.106f, 0.125f, 0.161f, 0.92f);
    [SerializeField] private Color textColor = new Color(0.925f, 0.894f, 0.824f, 1f);
    [SerializeField] private Color mutedColor = new Color(0.7f, 0.68f, 0.62f, 1f);

    private class Row
    {
        public GameObject root;
        public EffectIconView icon;
        public TextMeshProUGUI text;
    }

    private readonly List<Row> rows = new List<Row>();
    private readonly StringBuilder builder = new StringBuilder();
    private RectTransform panel;
    private TMP_FontAsset font;
    private Combatant bound;
    private bool subscribed;
    private float nextTickAt;

    private void Awake()
    {
        Build();
    }

    private void OnEnable()
    {
        TrySubscribe();
    }

    private void Start()
    {
        TrySubscribe();
    }

    private void OnDisable()
    {
        if (subscribed && SelectionManager.Instance != null)
            SelectionManager.Instance.OnSelectionChanged -= OnSelectionChanged;
        subscribed = false;
        Bind(null);
    }

    private void TrySubscribe()
    {
        if (subscribed || SelectionManager.Instance == null) return;
        SelectionManager.Instance.OnSelectionChanged += OnSelectionChanged;
        subscribed = true;
        OnSelectionChanged(SelectionManager.Instance.Current);
    }

    private void OnSelectionChanged(global::Selectable selected)
    {
        Bind(selected != null ? selected.GetComponent<Combatant>() : null);
    }

    private void Bind(Combatant combatant)
    {
        if (bound != null) bound.OnEffectsChanged -= Show;
        bound = combatant;
        if (bound != null) bound.OnEffectsChanged += Show;
        Show(bound != null ? bound.Effects : null);
    }

    private void Show(CombatantEffect[] effects)
    {
        if (panel == null) return;
        int count = effects?.Length ?? 0;
        panel.gameObject.SetActive(count > 0);
        if (count == 0) return;

        while (rows.Count < count) rows.Add(BuildRow());
        long now = ServerClock.UtcNowEpochMs;
        for (int index = 0; index < rows.Count; index++)
        {
            bool active = index < count;
            if (rows[index].root.activeSelf != active) rows[index].root.SetActive(active);
            if (!active) continue;
            rows[index].icon.Bind(effects[index], now);
            rows[index].text.text = RowText(effects[index], now);
        }
    }

    private void Update()
    {
        if (panel == null || !panel.gameObject.activeSelf || Time.unscaledTime < nextTickAt) return;
        nextTickAt = Time.unscaledTime + 0.1f;
        long now = ServerClock.UtcNowEpochMs;
        foreach (Row row in rows)
        {
            if (!row.root.activeSelf || row.icon.Effect == null) continue;
            row.icon.Tick(now);
            if (row.icon.Effect.HasTimer) row.text.text = RowText(row.icon.Effect, now);
        }
    }

    private string RowText(CombatantEffect effect, long now)
    {
        builder.Clear();
        builder.Append("<b>").Append(effect.name).Append("</b>");
        if (effect.stacks > 1) builder.Append(" x").Append(effect.stacks);
        if (effect.HasTimer)
        {
            builder.Append("  <color=#").Append(ColorUtility.ToHtmlStringRGB(mutedColor)).Append('>')
                .Append(EffectFormat.TimeText(effect.SecondsLeft(now))).Append("</color>");
        }
        if (!string.IsNullOrEmpty(effect.detail))
        {
            builder.Append("\n<size=").Append(Mathf.RoundToInt(lineFontSize)).Append("><color=#")
                .Append(ColorUtility.ToHtmlStringRGB(mutedColor)).Append('>').Append(effect.detail).Append("</color></size>");
        }
        if (effect.lines != null)
        {
            builder.Append("<size=").Append(Mathf.RoundToInt(lineFontSize)).Append('>');
            foreach (CombatantEffectLine line in effect.lines)
            {
                if (line == null) continue;
                bool helps = line.amount >= 0f != IsHarmfulWhenRaised(line.stat);
                Color tone = helps ? EffectFormat.BuffColor : EffectFormat.DebuffColor;
                builder.Append('\n').Append("<color=#").Append(ColorUtility.ToHtmlStringRGB(tone)).Append('>')
                    .Append(EffectFormat.LineText(line)).Append("</color>");
            }
            builder.Append("</size>");
        }
        return builder.ToString();
    }

    private static bool IsHarmfulWhenRaised(string stat) => stat != null && stat.EndsWith("amageTaken");

    private void Build()
    {
        if (panel != null) return;
        font = TMP_Settings.defaultFontAsset;

        GameObject panelObject = new GameObject("EffectsPanel", typeof(RectTransform));
        panelObject.layer = gameObject.layer;
        panelObject.transform.SetParent(transform, false);
        panel = panelObject.GetComponent<RectTransform>();
        panel.anchorMin = new Vector2(1f, 0f);
        panel.anchorMax = new Vector2(1f, 0f);
        panel.pivot = new Vector2(1f, 0f);
        panel.anchoredPosition = Vector2.zero;
        panel.sizeDelta = new Vector2(width, 0f);

        Image background = panelObject.AddComponent<Image>();
        background.color = panelColor;
        background.raycastTarget = false;

        VerticalLayoutGroup column = panelObject.AddComponent<VerticalLayoutGroup>();
        int pad = Mathf.RoundToInt(padding);
        column.padding = new RectOffset(pad, pad, pad, pad);
        column.spacing = rowGap;
        column.childAlignment = TextAnchor.UpperLeft;
        column.childControlWidth = true;
        column.childControlHeight = true;
        column.childForceExpandWidth = true;
        column.childForceExpandHeight = false;

        ContentSizeFitter fitter = panelObject.AddComponent<ContentSizeFitter>();
        fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        fitter.horizontalFit = ContentSizeFitter.FitMode.Unconstrained;

        panelObject.SetActive(false);
    }

    private Row BuildRow()
    {
        GameObject rowObject = new GameObject("EffectRow", typeof(RectTransform));
        rowObject.layer = panel.gameObject.layer;
        rowObject.transform.SetParent(panel, false);
        HorizontalLayoutGroup layout = rowObject.AddComponent<HorizontalLayoutGroup>();
        layout.spacing = padding;
        layout.childAlignment = TextAnchor.UpperLeft;
        layout.childControlWidth = true;
        layout.childControlHeight = true;
        layout.childForceExpandWidth = false;
        layout.childForceExpandHeight = false;

        EffectIconView icon = EffectIconView.Build(rowObject.transform, iconSize, font);

        GameObject textObject = new GameObject("Text", typeof(RectTransform));
        textObject.layer = rowObject.layer;
        textObject.transform.SetParent(rowObject.transform, false);
        TextMeshProUGUI text = textObject.AddComponent<TextMeshProUGUI>();
        text.font = font;
        text.fontSize = titleFontSize;
        text.color = textColor;
        text.alignment = TextAlignmentOptions.TopLeft;
        text.textWrappingMode = TextWrappingModes.Normal;
        text.richText = true;
        text.raycastTarget = false;
        LayoutElement textLayout = textObject.AddComponent<LayoutElement>();
        textLayout.flexibleWidth = 1f;

        return new Row { root = rowObject, icon = icon, text = text };
    }
}
