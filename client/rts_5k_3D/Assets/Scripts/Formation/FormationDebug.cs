using System;

public static class FormationDebug
{
    public static bool ShowAngles { get; private set; }

    public static event Action<bool> Changed;

    public static void SetShowAngles(bool show)
    {
        if (ShowAngles == show) return;
        ShowAngles = show;
        Changed?.Invoke(show);
    }
}
