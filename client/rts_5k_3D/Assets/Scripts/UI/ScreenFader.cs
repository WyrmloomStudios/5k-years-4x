using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.UI;

public class ScreenFader : MonoBehaviour
{
    public static ScreenFader Instance { get; private set; }

    [SerializeField] private Image fadeImage;
    [SerializeField] private float defaultDuration = 0.35f;
    [SerializeField] private bool startHidden = true;

    private void Awake()
    {
        Instance = this;

        if (fadeImage == null)
            fadeImage = GetComponent<Image>();

        if (startHidden)
            SetAlpha(0f);
    }

    public Task FadeIn(float duration = -1f) => FadeTo(1f, duration);

    public Task FadeOut(float duration = -1f) => FadeTo(0f, duration);

    public async Task FadeTo(float targetAlpha, float duration = -1f)
    {
        if (duration < 0f) duration = defaultDuration;

        fadeImage.raycastTarget = true;

        float startAlpha = fadeImage.color.a;
        float t = 0f;

        while (t < duration)
        {
            t += Time.unscaledDeltaTime;
            float a = Mathf.Lerp(startAlpha, targetAlpha, t / duration);
            SetAlpha(a);
            await Task.Yield();
        }

        SetAlpha(targetAlpha);

        fadeImage.raycastTarget = targetAlpha > 0.001f;
    }

    private void SetAlpha(float a)
    {
        Color c = fadeImage.color;
        c.a = a;
        fadeImage.color = c;
        fadeImage.raycastTarget = a > 0.001f;
    }
}