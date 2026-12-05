using System;

public static class ServerClock
{
    private static double offsetMs;

    public static bool Synced { get; private set; }

    public static void Sync(long serverEpochMs, double rttMs = 0)
    {
        long clientEpochMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        offsetMs = (serverEpochMs + rttMs / 2.0) - clientEpochMs;
        Synced = true;
    }

    public static long UtcNowEpochMs =>
        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + (long)offsetMs;

    public static DateTime UtcNow =>
        DateTimeOffset.FromUnixTimeMilliseconds(UtcNowEpochMs).UtcDateTime;
}
