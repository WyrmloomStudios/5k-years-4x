using System;
using System.Collections.Generic;

public static class ClientCommands
{
    private static readonly Dictionary<string, Func<string[], string>> handlers =
        new Dictionary<string, Func<string[], string>>(StringComparer.OrdinalIgnoreCase)
        {
            ["debugmarchangle"] = DebugMarchAngle,
        };

    public static bool TryRun(string raw, out string reply)
    {
        reply = null;
        if (string.IsNullOrEmpty(raw) || !raw.StartsWith("/")) return false;
        string[] parts = raw.Substring(1).Split((char[])null, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0 || !handlers.TryGetValue(parts[0], out Func<string[], string> handler)) return false;
        string[] arguments = new string[parts.Length - 1];
        Array.Copy(parts, 1, arguments, 0, arguments.Length);
        reply = handler(arguments);
        return true;
    }

    private static string DebugMarchAngle(string[] arguments)
    {
        bool show;
        if (arguments.Length == 0) show = !FormationDebug.ShowAngles;
        else if (arguments[0] == "1" || arguments[0].Equals("on", StringComparison.OrdinalIgnoreCase)) show = true;
        else if (arguments[0] == "0" || arguments[0].Equals("off", StringComparison.OrdinalIgnoreCase)) show = false;
        else return "Usage: /debugmarchangle 1 | 0";
        FormationDebug.SetShowAngles(show);
        return show ? "Formation angles shown." : "Formation angles hidden.";
    }
}
