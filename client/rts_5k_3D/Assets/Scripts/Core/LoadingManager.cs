using UnityEngine;
using UnityEngine.UI;
using TMPro;
using System;
using System.Collections.Generic;
using System.Linq;
using Cysharp.Threading.Tasks;

public class LoadingManager : MonoBehaviour
{
    public static LoadingManager Instance { get; private set; }

    [Header("UI")]
    [SerializeField] private GameObject panel;
    [SerializeField] private CanvasGroup canvasGroup;
    [SerializeField] private Image progressFill;
    [SerializeField] private TextMeshProUGUI statusText;
    [SerializeField] private float fadeDuration = 0.25f;

    public bool IsLoading { get; private set; }
    public event Action OnComplete;

    private void Awake()
    {
        if (Instance != null && Instance != this) { Destroy(gameObject); return; }
        Instance = this;
        HideImmediate();
    }

    public List<ILoadable> Discover()
    {
        return FindObjectsByType<MonoBehaviour>(FindObjectsInactive.Include)
            .OfType<ILoadable>()
            .OrderByDescending(s => s.LoadWeight)
            .ToList();
    }

    public async UniTask Run(IReadOnlyList<ILoadable> steps)
    {
        IsLoading = true;
        await Show();
        SetProgress(0f, "Loading...");

        float total = steps.Sum(s => Mathf.Max(0.0001f, s.LoadWeight));
        float done = 0f;

        foreach (ILoadable step in steps)
        {
            float weight = Mathf.Max(0.0001f, step.LoadWeight);
            float baseDone = done;

            var progress = Cysharp.Threading.Tasks.Progress.Create<float>(f =>
                SetProgress((baseDone + Mathf.Clamp01(f) * weight) / total, step.LoadLabel));

            try
            {
                await step.LoadAsync(progress);
            }
            catch (Exception e)
            {
                Debug.LogError($"[LoadingManager] Step '{step.LoadLabel}' failed: {e}");
            }

            done += weight;
            SetProgress(done / total, step.LoadLabel);
        }

        SetProgress(1f, "Ready");
        await Hide();
        IsLoading = false;
        OnComplete?.Invoke();
    }

    private void SetProgress(float value, string label)
    {
        if (progressFill != null) progressFill.fillAmount = Mathf.Clamp01(value);
        if (statusText != null && !string.IsNullOrEmpty(label)) statusText.text = label;
    }

    private async UniTask Show()
    {
        if (panel != null) panel.SetActive(true);
        if (canvasGroup != null) canvasGroup.blocksRaycasts = true;
        await FadeTo(1f);
    }

    private async UniTask Hide()
    {
        await FadeTo(0f);
        if (canvasGroup != null) canvasGroup.blocksRaycasts = false;
        if (panel != null) panel.SetActive(false);
    }

    private void HideImmediate()
    {
        if (canvasGroup != null)
        {
            canvasGroup.alpha = 0f;
            canvasGroup.blocksRaycasts = false;
        }
        if (panel != null) panel.SetActive(false);
    }

    private async UniTask FadeTo(float target)
    {
        if (canvasGroup == null || fadeDuration <= 0f)
        {
            if (canvasGroup != null) canvasGroup.alpha = target;
            return;
        }

        float start = canvasGroup.alpha;
        float t = 0f;
        while (t < fadeDuration)
        {
            t += Time.unscaledDeltaTime;
            canvasGroup.alpha = Mathf.Lerp(start, target, t / fadeDuration);
            await UniTask.Yield();
        }
        canvasGroup.alpha = target;
    }
}
