public static class MarchEmotes
{
    public static readonly string[] Keys = { "hello", "charge", "help", "retreat", "thanks", "gg" };

    public static string Label(string key)
    {
        switch (key)
        {
            case "hello": return "Hello!";
            case "charge": return "Charge!";
            case "help": return "Help!";
            case "retreat": return "Fall back!";
            case "thanks": return "Thanks!";
            case "gg": return "GG";
            default: return key;
        }
    }
}
