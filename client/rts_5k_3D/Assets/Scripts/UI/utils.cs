using System;
using System.Globalization;
using UnityEngine;
using UnityEngine.UI;

public static class UIUtils
{
    public static Canvas EnsureOverridingCanvas(GameObject target, int sortingOrder)
    {
        Canvas parentCanvas = target.transform.parent != null
            ? target.transform.parent.GetComponentInParent<Canvas>(includeInactive: true)
            : null;

        Canvas canvas = target.GetComponent<Canvas>();
        if (canvas == null) canvas = target.AddComponent<Canvas>();

        if (parentCanvas != null) canvas.sortingLayerID = parentCanvas.rootCanvas.sortingLayerID;
        canvas.overrideSorting = true;
        canvas.sortingOrder = sortingOrder;

        if (target.GetComponent<GraphicRaycaster>() == null) target.AddComponent<GraphicRaycaster>();

        return canvas;
    }

    public static string Capitalize(string text)
    {
        return char.ToUpper(text[0]) + text.Substring(1).ToLower();
    }

    public static string FormatNumberComma(long value)
    {
        return value.ToString("N0", CultureInfo.InvariantCulture);
    }

    public static string FormatNumberComma(int value)
    {
        return value.ToString("N0", CultureInfo.InvariantCulture);
    }

    public static string FormatNumberCompact(long value)
    {
        long abs = Math.Abs(value);
        string sign = value < 0 ? "-" : "";

        if (abs < 10_000)
            return sign + abs.ToString("N0", CultureInfo.InvariantCulture);

        (long divisor, string suffix) =
            abs >= 1_000_000_000_000 ? (1_000_000_000_000L, "T") :
            abs >= 1_000_000_000     ? (1_000_000_000L, "B") :
            abs >= 1_000_000         ? (1_000_000L, "M") :
                                       (1_000L, "k");

        long whole = abs / divisor;
        long tenth = (abs / (divisor / 10)) % 10;

        string number = tenth == 0 ? whole.ToString() : $"{whole}.{tenth}";
        return sign + number + suffix;
    }

    public static string FormatNumberCompact(int value)
    {
        return FormatNumberCompact((long)value);
    }

    public static Vector2 GetPointerPosition()
    {
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
        var pointer = UnityEngine.InputSystem.Pointer.current;
        return pointer != null ? pointer.position.ReadValue() : Vector2.zero;
#else
        if (Input.touchCount > 0) return Input.GetTouch(0).position;
        return Input.mousePosition;
#endif
    }

    public static bool PointerPressedThisFrame()
    {
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
        var pointer = UnityEngine.InputSystem.Pointer.current;
        return pointer != null && pointer.press.wasPressedThisFrame;
#else
        if (Input.touchCount > 0) return Input.GetTouch(0).phase == TouchPhase.Began;
        return Input.GetMouseButtonDown(0);
#endif
    }

    public static int ActiveTouchCount()
    {
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
        UnityEngine.InputSystem.Touchscreen touchscreen = UnityEngine.InputSystem.Touchscreen.current;
        if (touchscreen == null) return 0;
        int count = 0;
        foreach (UnityEngine.InputSystem.Controls.TouchControl touch in touchscreen.touches)
            if (touch.isInProgress) count++;
        return count;
#else
        return Input.touchCount;
#endif
    }

    public static Color GetContrastColor(Color backgroundColor)
    {
        float luminance = (0.299f * backgroundColor.r) + (0.587f * backgroundColor.g) + (0.114f * backgroundColor.b);
        return luminance > 0.5f ? Color.black : Color.white;
    }

    public static bool AnchorToWorld(RectTransform target, RectTransform space, Canvas canvas, Camera worldCamera, Vector3 worldPosition, Vector2 screenOffset)
    {
        if (target == null || space == null || worldCamera == null) return false;
        Vector3 screenPoint = worldCamera.WorldToScreenPoint(worldPosition);
        if (screenPoint.z <= 0f) return false;
        Camera canvasCamera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
        RectTransformUtility.ScreenPointToLocalPointInRectangle(space, (Vector2)screenPoint + screenOffset, canvasCamera, out Vector2 localPoint);
        target.anchoredPosition = localPoint;
        return true;
    }

    public static void FitScrollContentHorizontally(RectTransform content)
    {
        if (content == null) return;
        content.anchorMin = new Vector2(0f, 0f);
        content.anchorMax = new Vector2(0f, 1f);
        content.pivot = new Vector2(0f, 1f);
        content.anchoredPosition = Vector2.zero;
        ContentSizeFitter fitter = content.GetComponent<ContentSizeFitter>();
        if (fitter == null) fitter = content.gameObject.AddComponent<ContentSizeFitter>();
        fitter.horizontalFit = ContentSizeFitter.FitMode.PreferredSize;
        fitter.verticalFit = ContentSizeFitter.FitMode.Unconstrained;
    }

    public static Transform ScreenHudParent()
    {
        GameObject mainCanvas = GameObject.FindWithTag("MainCanvas");
        if (mainCanvas == null) return null;
        Transform safeArea = mainCanvas.transform.Find("SafeArea");
        return safeArea != null ? safeArea : mainCanvas.transform;
    }

    public static void ApplyRarityBackground(Image background, string rarity)
    {
        if (background == null) return;
        Sprite sprite = RarityBackgrounds.For(rarity);
        if (sprite == null)
        {
            background.color = GetRarityColor(rarity ?? string.Empty);
            return;
        }
        background.sprite = sprite;
        background.type = Image.Type.Simple;
        background.color = Color.white;
    }

    public static Color GetRarityColor(string rarity)
    {
        return rarity.ToLower() switch {
            "common"    => new Color(0.80f, 0.83f, 0.84f),
            "uncommon"  => new Color(0.04f, 0.56f, 0.33f),
            "rare"      => new Color(0.29f, 0.62f, 0.94f),
            "epic"      => new Color(0.45f, 0.15f, 0.69f),
            "legendary" => new Color(1.0f, 0.95f, 0.29f),
            "mythic"    => new Color(0.80f, 0.0f, 0.0f),
            _           => Color.white
        };
    }

    public static Color GetNpcClassificationColor(string classification)
    {
        return classification.ToLower() switch {
            "normal"     => new Color(0.6f, 0.65f, 0.7f),
            "elite"      => new Color(1.0f, 0.5f, 0.1f),
            "rare"       => new Color(0.0f, 0.85f, 1.0f),
            "rare_elite" => new Color(1.0f, 0.2f, 0.6f),
            "boss"       => new Color(0.85f, 0.0f, 0.1f),
            _            => Color.white
        };
    }

    public static Color TagColor(string tag)
    {
        switch (tag)
        {
            case "dps":       return Color.red;
            case "tank":      return Color.blue;
            case "infantry":  return Color.green;
            case "cavalry":   return Color.yellow;
            case "archer":    return Color.cyan;
            case "spearmen":  return Color.magenta;
            case "support":   return Color.green;
            case "healer":    return Color.yellow;
            case "buff":      return Color.cyan;
            case "debuff":    return Color.magenta;
            case "siege":     return Color.brown;
            case "hybrid":    return Color.gray;
            case "garrison":  return Color.orange;
            case "conquest":  return Color.purple;
            case "raiding":   return Color.pink;
            case "gathering": return Color.gray;
            case "spy":       return Color.yellow;
            case "slayer":    return Color.purple;
            default:          return Color.white;
        }
    }
}
