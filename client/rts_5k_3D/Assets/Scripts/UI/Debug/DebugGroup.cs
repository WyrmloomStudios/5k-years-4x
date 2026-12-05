using TMPro;
using UnityEngine;

public class DebugGroup : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI msText;
    [SerializeField] private TextMeshProUGUI fpsText;
    [SerializeField] private TextMeshProUGUI pingText;

    [Header("Frame time thresholds (ms)")]
    [Tooltip("At or under this = green (60 fps budget is ~16.7ms).")]
    [SerializeField] private int goodMs = 16;
    [Tooltip("Above this = red (30 fps budget is ~33.3ms). Between good and bad = yellow.")]
    [SerializeField] private int badMs = 33;

    [Header("FPS thresholds (higher is better)")]
    [Tooltip("At or above this = green.")]
    [SerializeField] private int goodFps = 60;
    [Tooltip("Below this = red. Between bad and good = yellow.")]
    [SerializeField] private int badFps = 30;

    [Header("Ping thresholds (ms, round-trip)")]
    [Tooltip("At or under this = green. Fine for a strategy MMO.")]
    [SerializeField] private int goodPing = 80;
    [Tooltip("Above this = red. Between good and bad = yellow.")]
    [SerializeField] private int badPing = 150;

    [Header("Colors")]
    [SerializeField] private Color goodColor = Color.green;
    [SerializeField] private Color tolerableColor = Color.yellow;
    [SerializeField] private Color badColor = Color.red;

    [Header("Refresh")]
    [Tooltip("How often (seconds) the readout updates. Frames are averaged over this window.")]
    [Range(0.1f, 2f)]
    [SerializeField] private float refreshInterval = 0.5f;
    [Tooltip("How often (seconds) the overlay pings the server to refresh RTT.")]
    [Range(0.5f, 10f)]
    [SerializeField] private float pingInterval = 2f;

    private float elapsed;
    private float accumulatedMs;
    private int sampleCount;
    private float pingElapsed;

    [SerializeField] private bool showDebug;
    public bool ShowDebug
    {
        get => showDebug;
        set
        {
            showDebug = value;
            gameObject.SetActive(value);
        }
    }

    private void OnEnable()
    {
        elapsed = 0f;
        accumulatedMs = 0f;
        sampleCount = 0;
        pingElapsed = pingInterval;
    }

    private void Update()
    {
        if (!showDebug) return;

        pingElapsed += Time.unscaledDeltaTime;
        if (pingElapsed >= pingInterval)
        {
            pingElapsed = 0f;
            ColyseusManager.Instance?.Ping();
        }

        accumulatedMs += Time.unscaledDeltaTime * 1000f;
        sampleCount++;
        elapsed += Time.unscaledDeltaTime;
        if (elapsed < refreshInterval) return;

        float avgMs = sampleCount > 0 ? accumulatedMs / sampleCount : 0f;
        elapsed = 0f;
        accumulatedMs = 0f;
        sampleCount = 0;

        int ms = Mathf.RoundToInt(avgMs);
        if (msText != null)
        {
            msText.text = $"{ms} ms";
            msText.color = Evaluate(ms, goodMs, badMs);
        }

        if (fpsText != null)
        {
            int fps = avgMs > 0f ? Mathf.RoundToInt(1000f / avgMs) : 0;
            fpsText.text = $"{fps} fps";
            fpsText.color = EvaluateHigherBetter(fps, goodFps, badFps);
        }

        HandlePing(ColyseusManager.Instance != null ? ColyseusManager.Instance.LastPingMs : 0);
    }

    private void HandlePing(int ping)
    {
        if (pingText == null) return;

        if (ping <= 0)
        {
            pingText.text = "-- ms";
            pingText.color = tolerableColor;
            return;
        }

        pingText.text = $"{ping} ms";
        pingText.color = Evaluate(ping, goodPing, badPing);
    }

    private Color Evaluate(int value, int good, int bad)
    {
        if (value <= good) return goodColor;
        if (value > bad) return badColor;
        return tolerableColor;
    }

    private Color EvaluateHigherBetter(int value, int good, int bad)
    {
        if (value >= good) return goodColor;
        if (value < bad) return badColor;
        return tolerableColor;
    }
}
