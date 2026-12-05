using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class CountdownTimer : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI timerText;
    [SerializeField] private Image fillImage;
    [SerializeField] private GameObject countdownContainer;

    public event Action Completed;

    public bool Running { get; private set; }

    private DateTime startUtc;
    private DateTime deadlineUtc;

    private void Awake()
    {
        countdownContainer.SetActive(false);
    }   

    public void StartCountdown(DateTime utcDeadline)
        => StartCountdown(ServerClock.UtcNow, utcDeadline);

    public void StartCountdown(DateTime utcStart, DateTime utcDeadline)
    {
        startUtc = utcStart;
        deadlineUtc = utcDeadline;
        Running = true;
        countdownContainer.SetActive(true);
        Tick();
    }

    public void StopCountdown()
    {
        Running = false;
        countdownContainer.SetActive(false);
    }

    private void Update()
    {
        if (Running) Tick();
    }

    private void Tick()
    {
        TimeSpan remaining = deadlineUtc - ServerClock.UtcNow;

        if (remaining <= TimeSpan.Zero)
        {
            if (fillImage != null) fillImage.fillAmount = 1f;
            StopCountdown();
            Completed?.Invoke();
            return;
        }

        if (timerText != null)
            timerText.text = FormatAbbreviated(remaining);

        if (fillImage != null)
        {
            double total = (deadlineUtc - startUtc).TotalSeconds;
            fillImage.fillAmount = total <= 0
                ? 1f
                : Mathf.Clamp01(1f - (float)(remaining.TotalSeconds / total));
        }
    }

    public static string FormatAbbreviated(TimeSpan t)
    {
        if (t < TimeSpan.Zero) t = TimeSpan.Zero;
        if (t.TotalDays >= 1) return $"{t.Days}d {t.Hours}h {t.Minutes}m";
        if (t.TotalHours >= 1) return $"{t.Hours}h {t.Minutes}m {t.Seconds}s";
        if (t.TotalMinutes >= 1) return $"{t.Minutes}m {t.Seconds}s";
        return $"{t.Seconds}s";
    }
}
