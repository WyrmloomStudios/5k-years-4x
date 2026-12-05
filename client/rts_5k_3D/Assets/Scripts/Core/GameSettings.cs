using UnityEngine;

public static class GameSettings
{
    private const string AutoCastSkillsKey = "settings.autoCastSkills";

    public static bool AutoCastSkills
    {
        get => PlayerPrefs.GetInt(AutoCastSkillsKey, 0) == 1;
        set
        {
            PlayerPrefs.SetInt(AutoCastSkillsKey, value ? 1 : 0);
            PlayerPrefs.Save();
        }
    }
}
