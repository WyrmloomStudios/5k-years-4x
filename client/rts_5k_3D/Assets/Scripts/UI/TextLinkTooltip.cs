using System;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;

[RequireComponent(typeof(TMP_Text))]
public class TextLinkTooltip : MonoBehaviour, IPointerClickHandler
{
    private TMP_Text text;

    public Func<string, TooltipData> Resolve { get; set; }

    private void Awake()
    {
        text = GetComponent<TMP_Text>();
    }

    public void OnPointerClick(PointerEventData eventData)
    {
        if (Tooltip.Instance == null || Resolve == null) return;

        int linkIndex = TMP_TextUtilities.FindIntersectingLink(text, eventData.position, eventData.pressEventCamera);
        if (linkIndex < 0)
        {
            Tooltip.Instance.Hide(this);
            return;
        }

        TooltipData data = Resolve(text.textInfo.linkInfo[linkIndex].GetLinkID());
        if (data == null)
        {
            Tooltip.Instance.Hide(this);
            return;
        }

        Tooltip.Instance.Show(data, eventData.position, this, latch: true);
    }

    private void OnDisable()
    {
        if (Tooltip.Instance != null && Tooltip.Instance.IsShownBy(this))
            Tooltip.Instance.Hide(this);
    }
}
