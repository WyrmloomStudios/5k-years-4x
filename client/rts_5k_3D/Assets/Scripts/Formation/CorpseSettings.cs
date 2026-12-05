using UnityEngine;

[CreateAssetMenu(fileName = "CorpseSettings", menuName = "Troops/Corpse Settings")]
public class CorpseSettings : ScriptableObject
{
    public const string ResourceName = "CorpseSettings";

    [Tooltip("Fallback body for any troop prefab that cannot be posed: no Death animator state and a rig the death clip below does not fit.")]
    public GameObject corpsePrefab;
    [Tooltip("Death animation whose last frame poses the fallback body, and any prefab sharing its rig.")]
    public AnimationClip deathClip;
    [Tooltip("Force every body on the field to the fallback model. Leave off so cavalry die as cavalry.")]
    public bool useForAllTypes = false;

    private static CorpseSettings cached;
    private static bool looked;

    public static CorpseSettings Load()
    {
        if (looked) return cached;
        looked = true;
        cached = Resources.Load<CorpseSettings>(ResourceName);
        return cached;
    }
}
