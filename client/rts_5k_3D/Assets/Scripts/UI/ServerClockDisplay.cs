using System.Globalization;
using TMPro;
using UnityEngine;

public class ServerClockDisplay : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI dateTimeText;

    [Tooltip("Prefix shown before the time. The clock is always UTC so events " +
             "(resets, daily/weekly, custom) read the same for every player.")]
    [SerializeField] private string prefix = "UTC ";

    [Tooltip("Custom .NET DateTime format string, applied to UTC time.")]
    [SerializeField] private string format = "MM/dd HH:mm:ss";

    [Tooltip("Seconds between label refreshes.")]
    [SerializeField] private float refreshInterval = 1f;

    private float nextRefresh;

    private void Reset()
    {
        dateTimeText = GetComponent<TextMeshProUGUI>();
    }

    private void Update()
    {
        if (dateTimeText == null) return;
        if (Time.unscaledTime < nextRefresh) return;
        nextRefresh = Time.unscaledTime + refreshInterval;

        if (!ServerClock.Synced)
        {
            dateTimeText.text = prefix + "--";
            return;
        }

        dateTimeText.text = prefix + ServerClock.UtcNow.ToString(format, CultureInfo.InvariantCulture);
    }
}
