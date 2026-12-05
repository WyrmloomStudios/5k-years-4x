using UnityEngine;
using UnityEngine.UI;

public class CommanderStarUI : MonoBehaviour
{
    public Image backgroundImage;
    public Image foregroundImage;

    public void SetFill(float t)
    {
        foregroundImage.fillAmount = Mathf.Clamp01(t);
    }

    public void SetSize(Vector2 size)
    {
        ((RectTransform)transform).sizeDelta = size;
        if (backgroundImage != null) ((RectTransform)backgroundImage.transform).sizeDelta = size;
        if (foregroundImage != null) ((RectTransform)foregroundImage.transform).sizeDelta = size;
    }
}
