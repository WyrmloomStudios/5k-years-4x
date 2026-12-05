using UnityEngine;
using UnityEngine.EventSystems;

public class TooltipTrigger : MonoBehaviour,
    IPointerEnterHandler, IPointerExitHandler, IPointerClickHandler
{
    public enum TriggerMode { HoverAndTap, HoverOnly, TapOnly }

    [SerializeField] private TriggerMode mode = TriggerMode.HoverAndTap;

    [Header("Static content (optional)")]
    [SerializeField] private string title;
    [SerializeField, TextArea] private string body;
    [SerializeField] private Sprite icon;

    private TooltipData runtimeData;
    private ITooltipContent provider;

    private bool ShownByMe => Tooltip.Instance != null && Tooltip.Instance.IsShownBy(this);

    private void Awake()
    {
        provider = GetComponent<ITooltipContent>();
    }

    public void SetContent(TooltipData data)
    {
        runtimeData = data;
        if (ShownByMe)
            ShowTooltip(UIUtils.GetPointerPosition(), Tooltip.Instance.IsLatched);
    }

    public void SetContent(string title, string body = null, Sprite icon = null)
        => SetContent(new TooltipData(title, body, icon));

    public void OnPointerEnter(PointerEventData eventData)
    {
        if (mode == TriggerMode.TapOnly) return;
        if (StolenFromOpenTooltip(eventData.position, hovering: true)) return;
        ShowTooltip(eventData.position, latch: false);
    }

    public void OnPointerExit(PointerEventData eventData)
    {
        if (mode == TriggerMode.TapOnly) return;
        if (ShownByMe && Tooltip.Instance.IsLatched) return;
        HideTooltip();
    }

    public void OnPointerClick(PointerEventData eventData)
    {
        if (mode == TriggerMode.HoverOnly) return;
        if (StolenFromOpenTooltip(eventData.position, hovering: false)) return;
        ShowTooltip(eventData.position, latch: true);
    }

    private bool StolenFromOpenTooltip(Vector2 screenPosition, bool hovering)
    {
        if (Tooltip.Instance == null || ShownByMe) return false;
        if (hovering && Tooltip.Instance.IsLatched) return true;

        return Tooltip.Instance.ContainsScreenPoint(screenPosition);
    }

    private void OnDisable()
    {
        if (ShownByMe) HideTooltip();
    }

    private void ShowTooltip(Vector2 screenPosition, bool latch)
    {
        TooltipData data = ResolveData();
        if (data == null || Tooltip.Instance == null) return;

        Tooltip.Instance.Show(data, screenPosition, this, latch);
    }

    private void HideTooltip()
    {
        if (Tooltip.Instance != null) Tooltip.Instance.Hide(this);
    }

    private TooltipData ResolveData()
    {
        if (runtimeData != null) return runtimeData;
        if (provider != null) return provider.GetTooltipData();
        if (string.IsNullOrEmpty(title) && string.IsNullOrEmpty(body)) return null;
        return new TooltipData(title, body, icon);
    }
}
