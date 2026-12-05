using UnityEngine;

[CreateAssetMenu(fileName = "RarityBackgrounds", menuName = "UI/Rarity Backgrounds")]
public class RarityBackgrounds : ScriptableObject
{
    public const string ResourceName = "RarityBackgrounds";

    public Sprite common;
    public Sprite uncommon;
    public Sprite rare;
    public Sprite epic;
    public Sprite legendary;

    private static RarityBackgrounds cached;
    private static bool looked;

    public static RarityBackgrounds Load()
    {
        if (looked) return cached;
        looked = true;
        cached = Resources.Load<RarityBackgrounds>(ResourceName);
        return cached;
    }

    public static Sprite For(string rarity)
    {
        RarityBackgrounds backgrounds = Load();
        if (backgrounds == null || string.IsNullOrEmpty(rarity)) return null;
        return rarity.ToLowerInvariant() switch
        {
            "common" => backgrounds.common,
            "uncommon" => backgrounds.uncommon,
            "rare" => backgrounds.rare,
            "epic" => backgrounds.epic,
            "legendary" => backgrounds.legendary,
            _ => null,
        };
    }
}
